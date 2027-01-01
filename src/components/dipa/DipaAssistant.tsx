import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Send, Mic, MicOff, Volume2, Square, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { loadAppProfile } from "@/lib/auth/appProfile";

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
  const [workspaceAccountName, setWorkspaceAccountName] = useState("");
  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setWorkspaceAccountName("Workspace visitor");
      return () => { active = false; };
    }

    const authName = user.name?.trim();
    const emailName = user.email?.split("@")[0]?.trim();
    setWorkspaceAccountName(authName && authName !== user.email ? authName : emailName || "Workspace account");

    // Resolve the same Workspace profile used by the Workspace dashboard.
    // Dipa does not create or assume a separate owner identity.
    void (async () => {
      const { data: appId, error } = await (supabase.rpc as any)(
        "ensure_self_app_access",
        { _app_slug: "workspace" }
      );
      if (error || typeof appId !== "string" || !appId) return;
      const profile = await loadAppProfile(user.id, appId);
      const displayName = profile?.display_name?.trim();
      if (active && displayName) setWorkspaceAccountName(displayName);
    })().catch(() => undefined);

    return () => { active = false; };
  }, [user?.id, user?.email, user?.name]);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  useEffect(() => {
    if (!open || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const refreshVoices = () => {
      voicesRef.current = synth.getVoices();
    };
    refreshVoices();
    synth.addEventListener("voiceschanged", refreshVoices);
    return () => synth.removeEventListener("voiceschanged", refreshVoices);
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

  const speak = (content: string) => {
    const text = cleanAnswer(content);
    if (!text) {
      setVoiceError("There is no response text to play.");
      return;
    }

    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setVoiceError("This browser does not support speech playback.");
      return;
    }

    const synth = window.speechSynthesis;
    synth.cancel();
    setSpeaking(false);
    setVoiceError("");

    // Voices are loaded as the Dipa panel opens. Keep speech.speak() directly
    // inside the click path to avoid browser autoplay/user-activation blocks.
    const voices = synth.getVoices();
    if (voices.length) voicesRef.current = voices;
    const availableVoices = voicesRef.current;

    const regionalVoice = availableVoices.find((voice) => /^en[-_]GH$/i.test(voice.lang))
      || availableVoices.find((voice) => /^en[-_]NG$/i.test(voice.lang))
      || availableVoices.find((voice) => /Ghanaian|Ghana|Nigerian|Nigeria/i.test(voice.name));

    const fallbackVoice = regionalVoice ? undefined
      : availableVoices.find((voice) => voice.default && /^en/i.test(voice.lang))
        || availableVoices.find((voice) => /^en[-_]ZA$/i.test(voice.lang))
        || availableVoices.find((voice) => /^en[-_]GB$/i.test(voice.lang))
        || availableVoices.find((voice) => /^en[-_]US$/i.test(voice.lang))
        || availableVoices.find((voice) => /^en/i.test(voice.lang));

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = regionalVoice?.lang || fallbackVoice?.lang || "en-GH";
    if (regionalVoice) utterance.voice = regionalVoice;
    else if (fallbackVoice) utterance.voice = fallbackVoice;
    utterance.rate = 0.94;
    utterance.pitch = 1;

    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      setSpeaking(false);
      if (event.error === "canceled" || event.error === "interrupted") return;
      setVoiceError(event.error === "not-allowed"
        ? "The browser blocked audio playback. Check the site's sound permission and press Listen again."
        : "The browser could not play speech. Check your device's speech settings and try again.");
    };

    if (!regionalVoice) {
      setVoiceError("This device has no Ghanaian or Nigerian English voice available. Playing with the closest installed English voice instead.");
    }
    synth.resume();
    synth.speak(utterance);
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <>
            <motion.button
              type="button"
              aria-label="Close Dipa panel"
              className="fixed inset-0 z-[70] cursor-default bg-slate-950/45 backdrop-blur-[2px]"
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
              transition={{ type: "tween", duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 right-0 z-[80] flex h-[100dvh] w-full max-w-[560px] flex-col overflow-hidden border-l border-[#25486D] bg-[#071D3A] text-white shadow-2xl"
            >
              <header className="flex shrink-0 items-center justify-between border-b border-[#1E3D62] bg-[#071D3A] px-5 py-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-primary/20 bg-card p-1.5">
                    <img src="/Dipa-icon.webp" alt="Dipa" className="h-full w-full object-contain" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-white">Dipa</h2>
                      <span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-200">Ready</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-300" title={workspaceAccountName}>{workspaceAccountName}</p>
                  </div>
                </div>
                <button type="button" onClick={onClose} aria-label="Close Dipa" className="rounded-lg p-2 text-slate-200 transition hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
              </header>

              <div ref={listRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-[#0A2343] px-4 py-5 text-white sm:px-6 sm:py-6">
                {messages.length === 0 && (
                  <div className="flex min-h-full flex-col justify-center">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-[#102F53] p-2 shadow-sm">
                      <img src="/Dipa-icon.webp" alt="" className="h-full w-full object-contain" />
                    </div>
                    <div className="text-center">
                      <h3 className="text-xl font-semibold tracking-tight text-white">Hello, I’m Dipa.</h3>
                      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-200">Ask me about Amineva Global, our products and initiatives, or explore a question beyond our ecosystem.</p>
                    </div>
                    <div className="mt-7 space-y-2">
                      {[
                        "What does Amineva Global do?",
                        "Tell me about AgroClimate.",
                        "What business problems do your solutions address?",
                        "How can I work with Amineva Global?",
                      ].map((suggestion) => (
                        <button key={suggestion} type="button" onClick={() => void sendMessage(suggestion)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#254B72] bg-[#0F2C50] px-4 py-3 text-left text-xs leading-5 text-white transition hover:border-sky-300/60 hover:bg-[#16406B]">
                          <span>{suggestion}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message, index) => (
                  <div key={index} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                    <div className={message.role === "user" ? "max-w-[88%] rounded-2xl rounded-br-md border border-sky-300/20 bg-[#1B4A73] px-4 py-3 text-sm leading-6 text-white" : "max-w-[96%] min-w-0 text-sm leading-7 text-white"}>
                      {message.role === "assistant" && <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-sky-200"><img src="/Dipa-icon.webp" alt="" className="h-4 w-4 object-contain" /> Dipa</div>}
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                      {message.role === "assistant" && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => speaking ? stopSpeaking() : speak(message.content)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 transition hover:bg-white/10 hover:text-white">
                            {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}{speaking ? "Stop audio" : "Listen"}
                          </button>
                          {message.sources?.map((source, sourceIndex) => (
                            <a key={sourceIndex} href={source.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 rounded-lg border border-white/20 px-2.5 py-1.5 text-[10px] text-slate-200 hover:bg-white/10 hover:text-white">
                              <ExternalLink className="h-3 w-3 shrink-0" /><span className="truncate">{source.title}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {busy && (
                  <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-2xl border border-[#31577F] bg-[#0D2B50] px-4 py-3 text-xs text-sky-100 shadow-sm">
                    <img src="/Dipa-icon.webp" alt="" className="h-5 w-5 animate-pulse object-contain" />
                    <span className="font-medium">Dipa reasoning…</span>
                    <span className="ml-1 inline-flex items-center gap-1" aria-hidden="true">
                      {[0, 1, 2].map((dot) => (
                        <span key={dot} className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-200" style={{ animationDelay: `${dot * 180}ms`, animationDuration: "900ms" }} />
                      ))}
                    </span>
                  </div>
                )}
              </div>

              <div className="shrink-0 border-t border-[#1E3D62] bg-[#071D3A] px-4 pb-4 pt-3 sm:px-6 sm:pb-5">
                {voiceError && <p role="status" className="mb-2 text-xs text-sky-100">{voiceError}</p>}
                <div className="flex items-end gap-2 rounded-2xl border border-[#35567B] bg-[#0B294B] p-2 shadow-inner transition focus-within:border-sky-300/70 focus-within:ring-2 focus-within:ring-sky-300/15">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}
                    rows={1}
                    placeholder="Talk to Dipa…"
                    aria-label="Message Dipa"
                    className="max-h-32 min-h-[42px] flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-6 text-white outline-none placeholder:text-slate-300"
                  />
                  <button type="button" onClick={toggleListening} aria-label={listening ? "Stop voice recording" : "Record a voice question"} className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${listening ? "bg-red-500 text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`}>
                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <button type="button" disabled={!input.trim() || busy} onClick={() => void sendMessage()} aria-label="Send message" className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-300 text-[#0B1F3A] transition hover:bg-sky-200 disabled:cursor-not-allowed disabled:opacity-40">
                    <Send className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2 text-center text-[10px] leading-4 text-slate-300">Dipa can make mistakes. Verify important information before acting.</p>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
