import { useState } from "react";
import { MessageCircle, Sparkles } from "lucide-react";
import DipaAssistant from "./DipaAssistant";

export default function DipaChatWidget() {
  const [open, setOpen] = useState(false);

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Dipa AI chat"
          aria-expanded={open}
          className="fixed bottom-6 right-6 z-[65] inline-flex h-14 items-center gap-2 rounded-full border border-primary/20 bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-xl shadow-primary/20 transition hover:-translate-y-0.5 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <span className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-white/10">
            <img src="/Dipa-icon.webp" alt="" className="h-full w-full object-contain" />
          </span>
          <span>Chat with Dipa</span>
          <Sparkles className="h-4 w-4 opacity-80" />
        </button>
      )}
      <DipaAssistant open={open} onClose={() => setOpen(false)} />
    </>
  );
}
