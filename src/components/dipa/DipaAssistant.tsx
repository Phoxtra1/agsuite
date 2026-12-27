import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Send, Mic, MicOff, Volume2, Square, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

type ChatMessage = { role: "user" | "assistant"; content: string; sources?: { title: string; url: string }[] };

function cleanAnswer(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/gs, "$1")
    .replace(/\*(.*?)\*/gs, "$1")
    .replace(/\*/g, "")
    .replace(/__(.*?)__/gs, "$1")
    .replace(/_(.*?)_/gs, "$1")
    .replace(/`{1,3}/g, "")
    .replace(/^\s*[-•]\s+/gm, "  ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default function DipaAssistant({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const accountOwnerName = user?.name?.trim() || user?.email?.split("@")[0] || "Account owner";
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [footerBottom, setFooterBottom] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const audioRef = useRef<AudioBufferSourceNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const speechRequestRef = useRef(0);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    speechRequestRef.current += 1;
    audioRef.current?.stop();
    audioRef.current?.disconnect();
    audioRef.current = null;
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") void audioContext.close();
  }, []);

  useEffect(() => {
    if (!open) return;
    const updateFooterBoundary = () => {
      const footer = document.querySelector("footer");
      if (footer) setFooterBottom(window.innerHeight - footer.getBoundingClientRect().top);
    };
    updateFooterBoundary();
    window.addEventListener("resize", updateFooterBoundary);
    window.addEventListener("scroll", updateFooterBoundary, true);
    return () => {
      window.removeEventListener("resize", updateFooterBoundary);
      window.removeEventListener("scroll", updateFooterBoundary, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const sendMessage = async (value?: string) => {
    const question = (value ?? input).trim();
    if (!question || busy) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: question }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setVoiceError("");
    try {
      const { data, error } = await supabase.functions.invoke("dipa-chat", {
        body: { messages: next.slice(-12).map(({ role, content }) => ({ role, content })) },
      });
      if (error) {
        console.error("[Dipa chat] Request failed:", error);
        let safeMessage = "Dipa is temporarily unable to reach its AI service. Please try again shortly.";
        const response = (error as any)?.context;
        if (response instanceof Response) {
          try {
            const payload = await response.clone().json();
            if (typeof payload?.error === "string" && payload.error.trim()) safeMessage = payload.error;
          } catch { /* Keep the visitor-facing fallback. */ }
        }
        throw new Error(safeMessage);
      }
      if (!data?.ok || typeof data.reply !== "string") throw new Error(data?.error || "Dipa could not complete that response.");
      setMessages([...next, { role: "assistant", content: cleanAnswer(data.reply), sources: Array.isArray(data.sources) ? data.sources : [] }]);
    } catch (error) {
      console.error("[Dipa chat] Response could not be completed:", error);
      const message = error instanceof Error && error.message
        ? error.message
        : "Dipa is temporarily unable to reach its AI service. Please try again shortly.";
      setMessages([...next, { role: "assistant", content: message }]);
    } finally {
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  };

  const toggleListening = () => {
    setVoiceError("");
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError("Voice input is not available in this browser. Please use the text box.");
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = "en-GH";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.onresult = (event: any) => {
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; i++) transcript += event.results[i][0].transcript;
        setInput(transcript);
      };
      recognition.onerror = () => {
        setListening(false);
        setVoiceError("I could not hear that clearly. Please try again.");
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setVoiceError("Voice input could not start. Check your microphone permission.");
    }
  };

  const speak = async (content: string) => {
    if (speaking) {
      stopSpeaking();
      return;
    }

    const text = cleanAnswer(content);
    if (!text) {
      setVoiceError("There is no response text to play.");
      return;
    }

    const requestId = ++speechRequestRef.current;
    setVoiceError("");
    setSpeaking(true);
    setVoiceLoading(true);

    let audioContext: AudioContext | null = null;

    try {
      // Unlock audio output directly from the user's Listen click before the
      // network request, so playback is not blocked by delayed user activation.
      const AudioContextConstructor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextConstructor) {
        throw new Error("This browser does not support Dipa's audio playback.");
      }

      audioContext = new AudioContextConstructor();
      audioContextRef.current = audioContext;
      await audioContext.resume();

      const { data, error } = await supabase.functions.invoke("dipa-speech", {
        body: { text },
      });

      if (requestId !== speechRequestRef.current) return;

      if (error) {
        let detail = "";
        const response = (error as any)?.context;
        if (response instanceof Response) {
          try {
            const payload = await response.clone().json();
            if (typeof payload?.error === "string" && payload.error.trim()) detail = payload.error;
          } catch { /* Use the safe fallback below. */ }
        }
        throw new Error(detail || data?.error || "Dipa's voice service could not be reached. Please try again.");
      }

      if (!data?.ok || typeof data.audio !== "string" || !data.audio) {
        throw new Error(data?.error || "Dipa did not return an audio response. Please try again.");
      }

      const binary = window.atob(data.audio);
      const audioBytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        audioBytes[index] = binary.charCodeAt(index);
      }

      const audioData = audioBytes.buffer.slice(
        audioBytes.byteOffset,
        audioBytes.byteOffset + audioBytes.byteLength,
      ) as ArrayBuffer;
      const decodedAudio = await audioContext.decodeAudioData(audioData);

      if (requestId !== speechRequestRef.current) return;
      if (audioContext.state === "suspended") await audioContext.resume();

      const source = audioContext.createBufferSource();
      source.buffer = decodedAudio;
      source.connect(audioContext.destination);
      audioRef.current = source;

      source.onended = () => {
        source.disconnect();
        if (requestId === speechRequestRef.current) {
          setSpeaking(false);
          setVoiceLoading(false);
          audioRef.current = null;
          if (audioContextRef.current === audioContext) {
            audioContextRef.current = null;
            if (audioContext && audioContext.state !== "closed") void audioContext.close();
          }
        }
      };

      setVoiceLoading(false);
      source.start(0);
    } catch (error) {
      if (requestId !== speechRequestRef.current) return;
      audioRef.current?.stop();
      audioRef.current?.disconnect();
      audioRef.current = null;
      if (audioContextRef.current === audioContext) audioContextRef.current = null;
      if (audioContext && audioContext.state !== "closed") void audioContext.close();
      setSpeaking(false);
      setVoiceLoading(false);
      setVoiceError(error instanceof Error && error.message
        ? error.message
        : "Dipa could not generate audio right now. Please try again.");
    }
  };

  const stopSpeaking = () => {
    speechRequestRef.current += 1;
    audioRef.current?.stop();
    audioRef.current?.disconnect();
    audioRef.current = null;
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") void audioContext.close();
    setSpeaking(false);
    setVoiceLoading(false);
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <>
            <motion.button
              type="button"
              aria-label="Close Dipa panel"
              className="fixed inset-x-0 top-16 z-[70] cursor-default bg-slate-950/15 backdrop-blur-[1px]"
              style={{ bottom: `${footerBottom}px` }}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={onClose}
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Dipa interactive dialogue"
              initial={{ x: "100%", opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: "100%", opacity: 0 }}
              transition={{ type: "spring", damping: 30, stiffness: 300 }}
              className="fixed right-0 top-16 z-[80] flex w-full max-w-[460px] flex-col overflow-hidden border-l border-t border-border bg-background shadow-2xl"
              style={{ bottom: `${footerBottom}px` }}
            >
              <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-primary/20 bg-card p-1.5">
                    <img src="/Dipa-icon.webp" alt="Dipa" className="h-full w-full object-contain" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-foreground">Dipa</h2>
                      <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Ready</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground" title={accountOwnerName}>{accountOwnerName}</p>
                  </div>
                </div>
                <button type="button" onClick={onClose} aria-label="Close Dipa" className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"><X className="h-5 w-5" /></button>
              </header>

              <div ref={listRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-5">
                {messages.length === 0 && (
                  <div className="flex min-h-full flex-col justify-center">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-primary/15 bg-card p-2 shadow-sm">
                      <img src="/Dipa-icon.webp" alt="" className="h-full w-full object-contain" />
                    </div>
                    <div className="text-center">
                      <h3 className="text-xl font-semibold tracking-tight text-foreground">Hello, I’m Dipa.</h3>
                      <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-muted-foreground">Ask me about Amineva Global, our products and initiatives, or explore a question beyond our ecosystem.</p>
                    </div>
                    <div className="mt-7 space-y-2">
                      {[
                        "What does Amineva Global do?",
                        "Tell me about AgroClimate.",
                        "What business problems do your solutions address?",
                        "How can I work with Amineva Global?",
                      ].map((suggestion) => (
                        <button key={suggestion} type="button" onClick={() => void sendMessage(suggestion)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left text-xs leading-5 text-foreground transition hover:border-primary/40 hover:bg-muted/60">
                          <span>{suggestion}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message, index) => (
                  <div key={index} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                    <div className={message.role === "user" ? "max-w-[88%] rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm leading-6 text-primary-foreground" : "max-w-[96%] min-w-0 text-sm leading-7 text-foreground"}>
                      {message.role === "assistant" && <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><img src="/Dipa-icon.webp" alt="" className="h-4 w-4 object-contain" /> Dipa</div>}
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                      {message.role === "assistant" && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => speaking ? stopSpeaking() : speak(message.content)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
                            {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}{voiceLoading ? "Preparing audio…" : speaking ? "Stop audio" : "Listen"}
                          </button>
                          {message.sources?.map((source, sourceIndex) => (
                            <a key={sourceIndex} href={source.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[10px] text-muted-foreground hover:text-foreground">
                              <ExternalLink className="h-3 w-3 shrink-0" /><span className="truncate">{source.title}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {busy && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <img src="/Dipa-icon.webp" alt="" className="h-5 w-5 animate-pulse object-contain" />
                    Dipa is preparing a response…
                  </div>
                )}
              </div>

              <div className="shrink-0 border-t border-border bg-card/70 px-4 pb-4 pt-3 sm:px-5">
                {voiceError && <p role="status" className="mb-2 text-xs text-muted-foreground">{voiceError}</p>}
                <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 shadow-sm transition focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}
                    rows={1}
                    placeholder="Talk to Dipa…"
                    aria-label="Message Dipa"
                    className="max-h-32 min-h-[42px] flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  <button type="button" onClick={toggleListening} aria-label={listening ? "Stop voice recording" : "Record a voice question"} className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${listening ? "bg-red-500 text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <button type="button" disabled={!input.trim() || busy} onClick={() => void sendMessage()} aria-label="Send message" className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
                    <Send className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2 text-center text-[10px] leading-4 text-muted-foreground">Dipa can make mistakes. Verify important information before acting.</p>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
