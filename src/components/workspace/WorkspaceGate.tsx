/**
 * WorkspaceGate — real account access online, explicitly enrolled local unlock
 * offline. Local unlock never creates an AuthContext user or cloud credential.
 */
import React, { createContext, useContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { loadAppProfile, type AppProfile } from "@/lib/auth/appProfile";
import { setWorkspaceUser } from "@/lib/workspace/scope";
import { PUBLIC_AUTH_PAUSED, TEMPORARY_WORKSPACE_SCOPE } from "@/lib/auth/availability";
import {
  getOfflineAccessProfile,
  hasOfflineAccess,
  setWorkspaceOfflineMode,
  selectOfflineAccessProfile,
  unlockOfflineWorkspace,
} from "@/lib/workspace/localAccess";

interface WorkspaceSession {
  userId: string;
  email: string;
  appId: string | null;
  profile: AppProfile | null;
  offline: boolean;
}

const Ctx = createContext<WorkspaceSession | null>(null);

export function useWorkspaceSession(): WorkspaceSession {
  return useContext(Ctx) ?? { userId: "", email: "", appId: null, profile: null, offline: false };
}

function OfflineUnlockScreen({
  email,
  onUnlock,
}: {
  email: string;
  onUnlock: (passphrase: string) => Promise<void>;
}) {
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { await onUnlock(passphrase); }
    catch (err: any) { setError(err?.message || "Unable to unlock this device."); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Amineva Workspace</p>
          <h1 className="mt-2 text-2xl font-semibold">Unlock this device</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Cloud sign-in is unavailable. Use the device passphrase you created while signed in to open this account's locally saved Workspace.
          </p>
          {email && <p className="mt-2 text-xs text-muted-foreground">Account: {email}</p>}
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Device passphrase</span>
          <input
            autoComplete="current-password"
            type="password"
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            required
          />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button disabled={busy || !passphrase} className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {busy ? "Unlocking…" : "Unlock Workspace offline"}
        </button>
        <p className="text-xs text-muted-foreground">
          Offline mode uses this browser's local files only. Cloud sync and account changes remain unavailable until you sign in again.
        </p>
        <a href="/" className="block text-center text-sm text-muted-foreground underline">Return to sign in</a>
      </form>
    </div>
  );
}

function TemporaryWorkspace({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setWorkspaceUser(TEMPORARY_WORKSPACE_SCOPE);
    setWorkspaceOfflineMode(true);
    setReady(true);
    return () => { setWorkspaceOfflineMode(false); setWorkspaceUser(null); };
  }, []);
  if (!ready) return null;
  return <Ctx.Provider value={{ userId: TEMPORARY_WORKSPACE_SCOPE, email: "", appId: null, profile: null, offline: true }}>{children}</Ctx.Provider>;
}

export function WorkspaceGate({ children }: { children: React.ReactNode }) {
  return PUBLIC_AUTH_PAUSED
    ? <TemporaryWorkspace>{children}</TemporaryWorkspace>
    : <AuthenticatedWorkspaceGate>{children}</AuthenticatedWorkspaceGate>;
}

function AuthenticatedWorkspaceGate({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [resolving, setResolving] = useState(true);
  const [offlineProfile, setOfflineProfile] = useState<{ userId: string; email: string } | null>(null);
  const [offlineProfileLoaded, setOfflineProfileLoaded] = useState(false);
  const [offlineSession, setOfflineSession] = useState(false);

  const effectiveUserId = user?.id || null;

  useEffect(() => {
    let active = true;
    getOfflineAccessProfile()
      .then((profile) => { if (active) setOfflineProfile(profile); })
      .catch(() => { if (active) setOfflineProfile(null); })
      .finally(() => { if (active) setOfflineProfileLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function resolve() {
      if (isLoading) return;
      if (!effectiveUserId) {
        setResolving(false);
        return;
      }

      setWorkspaceOfflineMode(false);
      setOfflineSession(false);
      setWorkspaceUser(effectiveUserId);
      setResolving(true);

      let appId: string | null = null;
      let profile: AppProfile | null = null;
      try {
        const { data, error } = await (supabase.rpc as any)(
          "ensure_self_app_access",
          { _app_slug: "workspace" }
        );
        if (!error) appId = (data as string) ?? null;
        if (appId) profile = await loadAppProfile(effectiveUserId, appId);
      } catch {
        // Local editing remains available; cloud provisioning may retry later.
      }

      const enrolled = await hasOfflineAccess(effectiveUserId).catch(() => false);
      if (enrolled) selectOfflineAccessProfile(effectiveUserId);
      if (cancelled) return;
      if (enrolled) setOfflineProfile({ userId: effectiveUserId, email: user?.email ?? "" });
      setSession({
        userId: effectiveUserId,
        email: user?.email ?? "",
        appId,
        profile,
        offline: false,
      });
      setResolving(false);
    }

    resolve();
    return () => { cancelled = true; };
  }, [isLoading, effectiveUserId, user?.email]);

  const handleOfflineUnlock = async (passphrase: string) => {
    const unlocked = await unlockOfflineWorkspace(passphrase);
    setWorkspaceUser(unlocked.userId);
    setWorkspaceOfflineMode(true);
    setOfflineSession(true);
    setSession({
      userId: unlocked.userId,
      email: unlocked.email,
      appId: null,
      profile: null,
      offline: true,
    });
  };

  if (isLoading || (effectiveUserId && resolving && !session) || (!effectiveUserId && !isAuthenticated && !offlineProfileLoaded)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-sm text-muted-foreground">Opening your workspace…</div>
      </div>
    );
  }

  if (!isAuthenticated && !effectiveUserId && !offlineSession) {
    if (offlineProfile) {
      return <OfflineUnlockScreen email={offlineProfile.email} onUnlock={handleOfflineUnlock} />;
    }
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/get-started?mode=signin&returnTo=${next}`} replace />;
  }

  if (!session) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/get-started?mode=signin&returnTo=${next}`} replace />;
  }

  return (
    <Ctx.Provider value={session}>
      {session.offline && (
        <div role="status" className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs text-foreground">
          Offline Workspace: local files only. Cloud reads, cloud writes and account changes are paused until you sign in again.
        </div>
      )}
      {children}
    </Ctx.Provider>
  );
}
