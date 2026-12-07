
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { verifySealCode } from "@/lib/sealAuth";

interface SuiteAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function SuiteAccessDialog({
  open,
  onOpenChange,
}: SuiteAccessDialogProps) {
  const navigate = useNavigate();

  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (loading) return;

    onOpenChange(nextOpen);

    if (!nextOpen) {
      setCode("");
      setShowCode(false);
      setError(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await verifySealCode(code.trim());

      if (!result.success) {
        setError(result.error || "Verification failed. Please try again.");
        setCode("");
        return;
      }

      setCode("");
      onOpenChange(false);
      navigate("/suite/console", { replace: true });
    } catch {
      setError("Unable to verify access code. Please try again.");
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById("footer-suite-access-code")?.focus();
        }}
      >
        <DialogHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl border border-primary/20 bg-primary/10">
            <ShieldCheck
              className="h-5 w-5 text-primary"
              aria-hidden="true"
            />
          </div>

          <DialogTitle>Suite Administrator Access</DialogTitle>

          <DialogDescription>
            Enter your System Manager Code to access the Suite dashboard.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          autoComplete="off"
          className="space-y-4"
        >
          <div className="space-y-2">
            <label
              htmlFor="footer-suite-access-code"
              className="text-sm font-medium text-foreground"
            >
              System Manager Code (alphanumeric)
            </label>

            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-primary"
                aria-hidden="true"
              />

              <Input
                id="footer-suite-access-code"
                name="suite-access-code"
                type={showCode ? "text" : "password"}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                required
                maxLength={128}
                pattern="[A-Za-z0-9]+"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                className="h-11 pl-9 pr-10 font-mono"
              />

              <button
                type="button"
                aria-label={
                  showCode
                    ? "Hide System Manager Code"
                    : "Show System Manager Code"
                }
                onClick={() => setShowCode((visible) => !visible)}
                className="absolute right-3 top-3 text-muted-foreground transition hover:text-foreground"
              >
                {showCode ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading || !code.trim()}
            className="h-11 w-full"
          >
            {loading ? (
              <>
                <Loader2
                  className="mr-2 h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                Verifying access
              </>
            ) : (
              <>
                Access Suite
                <ArrowRight
                  className="ml-2 h-4 w-4"
                  aria-hidden="true"
                />
              </>
            )}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
