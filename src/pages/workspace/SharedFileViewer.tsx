import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Download, ArrowLeft, Loader2, FolderLock, AlertTriangle, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import amvLogo from "@/assets/amv_global_logo.png";

interface SharedFile {
  id: string;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  access: "view" | "comment" | "edit";
  download_url: string;
  url_expires_in: number;
}

export default function SharedFileViewer() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [file, setFile] = useState<SharedFile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function resolveShare() {
      setLoading(true);
      setError("");
      setFile(null);
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("drive-share", {
          body: { action: "resolve", token },
        });
        if (invokeError) {
          let message = "This share link is invalid or has expired.";
          try {
            const payload = await (invokeError as any).context?.json?.();
            if (payload?.error) message = payload.error;
          } catch {
            // Keep the safe fallback message.
          }
          throw new Error(data?.error || message);
        }
        if (!data?.ok || !data?.file?.download_url) {
          throw new Error(data?.error || "This shared file is unavailable.");
        }
        if (active) setFile(data.file as SharedFile);
      } catch (err: any) {
        if (active) setError(err?.message || "Unable to open this share link.");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (token) resolveShare();
    else {
      setError("The share link is incomplete.");
      setLoading(false);
    }
    return () => { active = false; };
  }, [token]);

  const formatSize = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes < 0) return "File";
    if (bytes < 1024) return `${bytes} bytes`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="h-16 border-b border-border bg-card px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src={amvLogo} alt="" className="h-9 w-9 rounded-full" />
          <div>
            <div className="text-sm font-semibold text-foreground">Amineva Drive</div>
            <div className="text-[10px] text-muted-foreground uppercase tracking-widest">Secure shared file</div>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => navigate("/")} className="gap-2 rounded-xl text-xs">
          <ArrowLeft className="h-4 w-4" /> Exit Access
        </Button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-card border border-border rounded-3xl p-8 text-center space-y-6 shadow-xl">
          {loading ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Checking the shared file permission…</p>
            </div>
          ) : error ? (
            <>
              <div className="mx-auto h-16 w-16 bg-destructive/10 text-destructive rounded-3xl flex items-center justify-center">
                <AlertTriangle className="h-8 w-8" />
              </div>
              <h1 className="text-xl font-bold text-foreground">Share unavailable</h1>
              <p role="alert" className="text-sm text-muted-foreground">{error}</p>
            </>
          ) : file ? (
            <>
              <div className="mx-auto h-16 w-16 bg-primary/10 text-primary rounded-3xl flex items-center justify-center">
                <FolderLock className="h-8 w-8" />
              </div>
              <div className="space-y-2">
                <h1 className="text-xl font-bold text-foreground">Shared Workspace file</h1>
                <p className="text-sm text-muted-foreground">This link was verified against the Amineva Drive share registry.</p>
              </div>
              <div className="p-4 bg-muted/40 rounded-2xl flex items-center justify-between gap-3 border border-border/40 text-left">
                <div className="min-w-0 flex items-center gap-3">
                  <FileText className="h-8 w-8 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{formatSize(file.size_bytes)} · {file.mime_type || "File"}</p>
                  </div>
                </div>
                <Button asChild size="sm" className="shrink-0 gap-2">
                  <a href={file.download_url} target="_blank" rel="noopener noreferrer">
                    <Download className="h-4 w-4" /> Open file
                  </a>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">The temporary file link expires in 10 minutes. Reopen this page to request a new one.</p>
            </>
          ) : null}
        </div>
      </main>

      <footer className="py-4 border-t border-border text-center text-[10px] text-muted-foreground bg-card/40">
        © {new Date().getFullYear()} Amineva Workspace. Private files are served through temporary signed links.
      </footer>
    </div>
  );
}
