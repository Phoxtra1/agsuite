import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ShieldCheck, KeyRound, Loader2, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { clearSealSession, isSealAuthenticated, validateSealSession, verifySealCode } from "@/lib/sealAuth";

export default function Seal() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      if (isSealAuthenticated() && await validateSealSession()) {
        if (active) navigate("/suite/console", { replace: true });
        return;
      }
      clearSealSession();
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [navigate]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!code) { setError("Enter your administrator access code."); return; }
    setLoading(true);
    const result = await verifySealCode(code);
    if (!result.success) {
      setError(result.error || "Access could not be verified.");
      setLoading(false);
      return;
    }
    setCode("");
    navigate("/suite/console", { replace: true });
  };

  return (
    <main className="min-h-screen bg-slate-950 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
      <motion.section initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-sm bg-slate-900/95 border border-white/10 rounded-2xl p-6 shadow-2xl relative z-10">
        <div className="flex justify-center mb-6">
          <div className="h-12 w-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
        </div>
        <div className="text-center mb-6">
          <h1 className="text-lg font-semibold text-white">Administrator Access</h1>
          <p className="text-xs text-slate-400 mt-2 leading-5">Enter your administrator access code to continue.</p>
        </div>
        {error && <div role="alert" className="mb-4 rounded-lg border border-rose-500/20 bg-rose-500/10 p-3 text-center text-xs text-rose-300">{error}</div>}
        {loading ? (
          <div className="flex justify-center py-5"><Loader2 className="h-5 w-5 animate-spin text-emerald-400" /></div>
        ) : (
          <form onSubmit={submit} autoComplete="off" className="space-y-3.5">
            <div className="relative">
              <Input type={showCode ? "text" : "password"} value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Administrator access code" autoComplete="current-password"
                autoFocus required maxLength={256}
                className="h-11 bg-slate-950 border-white/10 text-white placeholder-slate-500 pr-11" />
              <button type="button" onClick={() => setShowCode(v => !v)}
                aria-label={showCode ? "Hide access code" : "Show access code"}
                className="absolute right-3 top-3.5 text-slate-500 hover:text-slate-200">
                {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Button type="submit" disabled={loading || !code}
              className="w-full h-11 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="flex items-center justify-center gap-2"><KeyRound className="h-4 w-4" />Open Admin Dashboard</span>}
            </Button>
          </form>
        )}
      </motion.section>
    </main>
  );
}
