import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Send, Mic, MicOff, Volume2, Square, Sparkles, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type ChatMessage = { role: "user" | "assistant"; content: string; sources?: { title: string; url: string }[] };

function cleanAnswer(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/gs, "$1")
    .replace(/\*(.*?)\*/gs, "$1")\n    .replace(/\*/g, "")
    .replace(/__(.*?)__/gs, "$1")
    .replace(/_(.*?)_/gs, "$1")
    .replace(/`{1,3}/g, "")
    .replace(/^\s*[-•]\s+/gm, "  ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default function DipperAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  const sendMessage = async (value?: string) => {
    const question = (value ?? input).trim();
    if (!question || busy) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: question }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setVoiceError("");
    try {
      const { data, error } = await supabase.functions.invoke("dipper-chat", {
        body: { messages: next.slice(-12).map(({ role, content }) => ({ role, content })) },
      });
      if (error) throw error;
      if (!data?.ok || typeof data.reply !== "string") throw new Error(data?.error || "Dipper could not complete that response.");
      setMessages([...next, { role: "assistant", content: cleanAnswer(data.reply), sources: Array.isArray(data.sources) ? data.sources : [] }]);
    } catch {
      setMessages([...next, { role: "assistant", content: "I’m sorry, I couldn’t complete that just now. Please try again in a moment." }]);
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
    if (!("speechSynthesis" in window)) {
      setVoiceError("Audio playback is not available in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanAnswer(content));
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find((voice) => /en[-_]GH/i.test(voice.lang))
      || voices.find((voice) => /en[-_]NG/i.test(voice.lang))
      || voices.find((voice) => /en[-_]GB/i.test(voice.lang))
      || voices.find((voice) => /^en/i.test(voice.lang));
    if (preferred) utterance.voice = preferred;
    utterance.lang = preferred?.lang || "en-GB";
    utterance.rate = 0.94;
    utterance.pitch = 1;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  return (
    <>
      <motion.button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Close Dipper assistant" : "Open Dipper assistant"}
        aria-expanded={open}
        className="group relative flex min-h-[148px] w-full flex-col overflow-hidden rounded-xl border border-primary/30 bg-card/95 p-3.5 text-left shadow-sm transition hover:-translate-y-1 hover:border-primary/60 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-[154px] sm:p-4"
        whileHover={{ y: -3 }}
        whileTap={{ scale: 0.99 }}
      >
        <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-primary/10 blur-2xl transition group-hover:bg-primary/20" />
        <div className="relative flex w-full items-start justify-between gap-3">
          <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-primary/20 bg-background p-1.5">
            <img src="/Dipa-icon.webp" alt="Dipper AI icon" className="h-full w-full object-contain" />
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> AI assistant
          </span>
        </div>
        <div className="relative mt-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Ask Dipper</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Explore Amineva, discover our solutions, or ask a question about the wider world.</p>
        </div>
        <div className="relative mt-auto pt-2.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-primary/80">Start a conversation</div>
      </motion.button>

      <AnimatePresence>
        {open && (
          <>
            <motion.button
              type="button"
              aria-label="Close Dipper panel"
              className="fixed inset-0 z-[70] bg-slate-950/25 backdrop-blur-[1px] lg:hidden"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Dipper AI assistant"
              initial={{ x: "100%", opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: "100%", opacity: 0 }}
              transition={{ type: "spring", damping: 30, stiffness: 300 }}
              className="fixed inset-y-0 right-0 z-[80] flex w-full max-w-[460px] flex-col border-l border-border bg-background shadow-2xl"
            >
              <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-primary/20 bg-card p-1.5">
                    <img src="/Dipa-icon.webp" alt="Dipper" className="h-full w-full object-contain" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-foreground">Dipper</h2>
                      <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Ready</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">Amineva Global AI companion</p>
                  </div>
                </div>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close Dipper" className="rounded-lg p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"><X className="h-5 w-5" /></button>
              </header>

              <div ref={listRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-5">
                {messages.length === 0 && (
                  <div className="flex min-h-full flex-col justify-center">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-primary/15 bg-card p-2 shadow-sm">
                      <img src="/Dipa-icon.webp" alt="" className="h-full w-full object-contain" />
                    </div>
                    <div className="text-center">
                      <h3 className="text-xl font-semibold tracking-tight text-foreground">Hello, I’m Dipper.</h3>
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
                          <span>{suggestion}</span><Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message, index) => (
                  <div key={index} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                    <div className={message.role === "user" ? "max-w-[88%] rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm leading-6 text-primary-foreground" : "max-w-[96%] min-w-0 text-sm leading-7 text-foreground"}>
                      {message.role === "assistant" && <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><img src="/Dipa-icon.webp" alt="" className="h-4 w-4 object-contain" /> Dipper</div>}
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                      {message.role === "assistant" && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => speaking ? stopSpeaking() : speak(message.content)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
                            {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}{speaking ? "Stop audio" : "Listen"}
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
                    Dipper is preparing a response…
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
                    placeholder="Ask Dipper anything…"
                    aria-label="Message Dipper"
                    className="max-h-32 min-h-[42px] flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  <button type="button" onClick={toggleListening} aria-label={listening ? "Stop voice recording" : "Record a voice question"} className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${listening ? "bg-red-500 text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <button type="button" disabled={!input.trim() || busy} onClick={() => void sendMessage()} aria-label="Send message" className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
                    <Send className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2 text-center text-[10px] leading-4 text-muted-foreground">Dipper can make mistakes. Verify important information before acting.</p>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
