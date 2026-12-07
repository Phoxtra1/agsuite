import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { validateSealSession, verifySuiteAccessCode } from "@/lib/sealAuth";

export default function Seal() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;
    validateSealSession().then((valid) => {
      if (!active) return;
      if (valid) navigate("/suite/console", { replace: true });
      else setCheckingSession(false);
    });
    return () => { active = false; };
  }, [navigate]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    const result = await verifySuiteAccessCode(code);
    setLoading(false);

    if (!result.success) {
      setError(result.error || "Verification failed. Please try again.");
      setCode("");
      return;
    }

    setCode("");
    navigate("/suite/console", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 relative overflow-hidden select-none">
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-sm bg-slate-900/90 border border-white/10 rounded-2xl p-6 backdrop-blur-xl shadow-2xl z-10 relative flex flex-col items-center"
      >
        <div className="flex items-center justify-center mb-6">
          <div className="h-12 w-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-500/10">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="w-full bg-rose-500/10 border border-rose-500/20 text-rose-300 p-2.5 rounded-lg text-xs mb-4 text-center font-medium"
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        {checkingSession ? (
          <div className="w-full h-11 flex items-center justify-center" role="status">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            <span className="sr-only">Checking administrator session</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} autoComplete="off" className="w-full space-y-3.5">
            <div className="space-y-2">
              <label htmlFor="suite-access-code" className="block text-xs font-medium text-slate-300">
                System Manager Code (alphanumeric)
              </label>
              <div className="relative">
                <Input
                  id="suite-access-code"
                  name="suite-access-code"
                  type={showCode ? "text" : "password"}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  required
                  autoFocus
                  maxLength={128}
                  pattern="[A-Za-z0-9]+"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  className="h-11 bg-slate-950/80 border-white/10 text-white placeholder-slate-500 focus-visible:ring-emerald-500/40 font-mono text-sm pl-9 pr-10"
                />
                <KeyRound className="h-4 w-4 text-emerald-400 absolute left-3 top-3.5 pointer-events-none" />
                <button
                  type="button"
                  aria-label={showCode ? "Hide System Manager Code" : "Show System Manager Code"}
                  onClick={() => setShowCode((visible) => !visible)}
                  className="absolute right-3 top-3.5 text-slate-500 hover:text-slate-300 transition"
                >
                  {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading || !code.trim()}
              className="w-full h-11 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold transition-all shadow-lg shadow-emerald-500/20 mt-1"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin text-slate-950" aria-label="Verifying access code" />
              ) : (
                <span className="flex items-center justify-center gap-2">
                  Access Suite
                  <ArrowRight className="h-4 w-4" />
                </span>
              )}
            </Button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
