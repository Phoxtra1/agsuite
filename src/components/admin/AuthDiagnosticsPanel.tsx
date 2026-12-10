import React, { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getSealToken } from "@/lib/sealAuth";
import { probeSucceeded } from "@/lib/auth/diagnostics";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  RefreshCw,
  ShieldCheck,
  User,
  AlertCircle,
  CheckCircle,
  Activity,
  Database,
  HardDrive,
  Clock,
  Radio,
  Zap,
  Server,
} from "lucide-react";

interface DiagnosticLog {
  id: string;
  time: string;
  type: "info" | "success" | "warning" | "error";
  message: string;
}

interface DiagnosticState {
  sessionStatus: "active" | "none" | "loading";
  adminValid: boolean;
  checkedAt: string | null;
  userId: string | null;
  email: string | null;
  provider: string | null;
  sessionExpiresAt: string | null;
  emailVerified: boolean;
  serverLatencyMs: number | null;
  serverHealthy: boolean;
  dbAccess: {
    profiles: boolean;
    products: boolean;
    userAppAccess: boolean;
    moduleAccess: boolean;
  };
  storageAccess: {
    assetsBucket: boolean;
    driveBucket: boolean;
  };
  lastError: string | null;
  logs: DiagnosticLog[];
}

const initial: DiagnosticState = {
  sessionStatus: "loading",
  adminValid: false,
  checkedAt: null,
  userId: null,
  email: null,
  provider: null,
  sessionExpiresAt: null,
  emailVerified: false,
  serverLatencyMs: null,
  serverHealthy: false,
  dbAccess: {
    profiles: false,
    products: false,
    userAppAccess: false,
    moduleAccess: false,
  },
  storageAccess: {
    assetsBucket: false,
    driveBucket: false,
  },
  lastError: null,
  logs: [],
};

export function AuthDiagnosticsPanel() {
  const [state, setState] = useState<DiagnosticState>(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const running = useRef(false);
  const mounted = useRef(false);
  const autoRefreshTimer = useRef<NodeJS.Timeout | null>(null);

  const addLog = useCallback((type: DiagnosticLog["type"], message: string) => {
    const newLog: DiagnosticLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      time: new Date().toLocaleTimeString(),
      type,
      message,
    };
    setState((prev) => ({
      ...prev,
      logs: [newLog, ...prev.logs].slice(0, 15),
    }));
  }, []);

  const runFullDiagnostics = useCallback(async () => {
    if (running.current || !mounted.current) return;
    running.current = true;
    setRefreshing(true);
    const next: DiagnosticState = { ...initial, sessionStatus: "none" };
    const errors: string[] = [];
    try {
      const pingStart = performance.now();
      const products = await supabase.from("products").select("id").limit(1);
      next.serverLatencyMs = Math.round(performance.now() - pingStart);
      next.serverHealthy = probeSucceeded(products);
      next.dbAccess.products = next.serverHealthy;
      if (products.error) errors.push(`Product read: ${products.error.message}`);

      const token = getSealToken();
      if (token) {
        const admin = await supabase.functions.invoke("seal-auth", { body: { action: "session", token } });
        next.adminValid = !admin.error && admin.data?.valid === true;
        if (!next.adminValid) errors.push("Administrator session validation failed.");
      }

      const { data: { session }, error } = await supabase.auth.getSession();
      if (error) errors.push(error.message);
      if (session?.user) {
        const verified = await supabase.auth.getUser();
        if (!verified.error && verified.data.user) {
          next.sessionStatus = "active";
          next.userId = verified.data.user.id;
          next.email = verified.data.user.email ?? null;
          next.provider = verified.data.user.app_metadata?.provider ?? "email";
          next.sessionExpiresAt = session.expires_at ? new Date(session.expires_at * 1000).toLocaleTimeString() : null;
          next.emailVerified = Boolean(verified.data.user.email_confirmed_at);
        } else errors.push(verified.error?.message ?? "User session validation failed.");
      }

      const [profiles, access, modules, assets, drive] = await Promise.all([
        supabase.from("profiles").select("id").limit(1),
        supabase.from("user_app_access").select("id").limit(1),
        supabase.from("module_access").select("id").limit(1),
        supabase.storage.from("suite_assets").list("", { limit: 1 }),
        supabase.storage.from("workspace-drive").list("", { limit: 1 }),
      ]);
      next.dbAccess.profiles = probeSucceeded(profiles);
      next.dbAccess.userAppAccess = probeSucceeded(access);
      next.dbAccess.moduleAccess = probeSucceeded(modules);
      next.storageAccess.assetsBucket = probeSucceeded(assets);
      next.storageAccess.driveBucket = probeSucceeded(drive);
      for (const [label, result] of [["profiles", profiles], ["user_app_access", access], ["module_access", modules], ["suite_assets", assets], ["workspace-drive", drive]] as const) {
        if (result.error) errors.push(`${label}: ${result.error.message}`);
      }
    } catch {
      errors.push("Could not complete the backend checks.");
    } finally {
      next.lastError = errors.join(" · ") || null;
      next.checkedAt = new Date().toLocaleTimeString();
      if (mounted.current) {
        const log: DiagnosticLog = { id: crypto.randomUUID(), time: next.checkedAt ?? "", type: errors.length ? "warning" : "success", message: errors.length ? "Backend check completed with errors." : "Backend read checks completed." };
        setState(prev => ({ ...next, logs: [log, ...prev.logs].slice(0, 15) }));
        setRefreshing(false);
      }
      running.current = false;
    }
  }, []);

  // Reactive Listener for Auth State Changes
  useEffect(() => {
    mounted.current = true;
    void runFullDiagnostics();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      addLog(
        event === "SIGNED_IN" ? "success" : event === "SIGNED_OUT" ? "warning" : "info",
        `Auth event: ${event} ${session?.user?.email ? `(${session.user.email})` : ""}`
      );
      // Defer network work until the auth callback releases its lock.
      setTimeout(() => { void runFullDiagnostics(); }, 0);
    });

    return () => { mounted.current = false; subscription.unsubscribe(); };
  }, [runFullDiagnostics, addLog]);

  // Real-time Polling Interval
  useEffect(() => {
    if (autoRefresh) {
      autoRefreshTimer.current = setInterval(() => {
        runFullDiagnostics();
      }, 5000);
    } else if (autoRefreshTimer.current) {
      clearInterval(autoRefreshTimer.current);
    }

    return () => {
      if (autoRefreshTimer.current) clearInterval(autoRefreshTimer.current);
    };
  }, [autoRefresh, runFullDiagnostics]);

  return (
    <div className="space-y-6">
      {/* Top Real-time Server Health Bar */}
      <Card className="border-border bg-card shadow-sm">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="relative">
              <Server className="h-6 w-6 text-primary" />
              <span className={`absolute -top-1 -right-1 flex h-3 w-3`}>
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${state.serverHealthy ? "bg-emerald-400 opacity-75" : "bg-amber-400 opacity-75"}`}></span>
                <span className={`relative inline-flex rounded-full h-3 w-3 ${state.serverHealthy ? "bg-emerald-500" : "bg-amber-500"}`}></span>
              </span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground text-sm">Lovable Cloud</span>
                <Badge variant="outline" className="text-xs">{refreshing ? "Checking…" : state.serverHealthy ? "Product read succeeded" : "Product read unavailable"}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Last checked: {state.checkedAt ?? "Not checked"} · Administrator session: {state.adminValid ? "Validated" : "Not validated"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="flex items-center gap-1.5 justify-end text-xs font-medium text-foreground">
                <Activity className="h-3.5 w-3.5 text-emerald-500" />
                {state.serverLatencyMs !== null ? `${state.serverLatencyMs} ms` : "—"}
              </div>
              <span className="text-[10px] text-muted-foreground">Product read latency</span>
            </div>

            <div className="flex items-center gap-2 border-l border-border pl-4">
              <Switch id="auto-refresh" checked={autoRefresh} onCheckedChange={setAutoRefresh} />
              <Label htmlFor="auto-refresh" className="text-xs text-muted-foreground cursor-pointer flex items-center gap-1">
                <Radio className={`h-3 w-3 ${autoRefresh ? "text-emerald-500 animate-pulse" : "text-muted-foreground"}`} />
                Auto-check 5s
              </Label>
            </div>

            <Button variant="outline" size="sm" onClick={runFullDiagnostics} disabled={refreshing} className="gap-1.5">
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Ping Now
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Main Grid: Session Status & Collection Health */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* User Identity & Session Status */}
        <Card className="border-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" />
                User Authentication & Session
              </span>
              <Badge variant={state.sessionStatus === "active" ? "default" : "destructive"}>
                {state.sessionStatus === "loading" ? "Validating…" : state.sessionStatus === "active" ? "Session Active" : "Signed Out"}
              </Badge>
            </CardTitle>
            <CardDescription>Lovable Cloud user session, separate from administrator access</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between items-center py-1.5 border-b border-border">
              <span className="text-xs text-muted-foreground">User ID</span>
              <code className="text-xs font-mono text-foreground font-semibold">{state.userId || "—"}</code>
            </div>
            <div className="flex justify-between items-center py-1.5 border-b border-border">
              <span className="text-xs text-muted-foreground">Account Email</span>
              <span className="text-xs font-medium text-foreground">{state.email || "Guest User"}</span>
            </div>
            <div className="flex justify-between items-center py-1.5 border-b border-border">
              <span className="text-xs text-muted-foreground">Auth Provider</span>
              <Badge variant="outline" className="text-[10px]">{state.provider || "—"}</Badge>
            </div>
            <div className="flex justify-between items-center py-1.5 border-b border-border">
              <span className="text-xs text-muted-foreground">Session Expiration</span>
              <span className="text-xs font-mono text-foreground">{state.sessionExpiresAt || "—"}</span>
            </div>
            <div className="flex justify-between items-center py-1.5">
              <span className="text-xs text-muted-foreground">Email Verification</span>
              <Badge variant={state.emailVerified ? "default" : "secondary"} className="text-[10px] gap-1">
                {state.emailVerified ? <CheckCircle className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                {state.emailVerified ? "Verified" : "Pending"}
              </Badge>
            </div>

            {state.lastError && (
              <div className="mt-2 flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="break-all">{state.lastError}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Real-time Database & Storage Health */}
        <Card className="border-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Database className="h-5 w-5 text-primary" />
              Database & Storage Telemetry
            </CardTitle>
            <CardDescription>Read checks under the current user’s permissions; empty results do not prove access to private records. Writes and uploads are not tested here.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Database Collections</span>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between p-2 rounded-md border border-border bg-muted/40">
                  <span className="text-xs text-foreground font-medium">profiles</span>
                  {state.dbAccess.profiles ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                </div>
                <div className="flex items-center justify-between p-2 rounded-md border border-border bg-muted/40">
                  <span className="text-xs text-foreground font-medium">products</span>
                  {state.dbAccess.products ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                </div>
                <div className="flex items-center justify-between p-2 rounded-md border border-border bg-muted/40">
                  <span className="text-xs text-foreground font-medium">user_app_access</span>
                  {state.dbAccess.userAppAccess ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                </div>
                <div className="flex items-center justify-between p-2 rounded-md border border-border bg-muted/40">
                  <span className="text-xs text-foreground font-medium">module_access</span>
                  {state.dbAccess.moduleAccess ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Storage Buckets</span>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between p-2 rounded-md border border-border bg-muted/40">
                  <span className="text-xs text-foreground font-medium">suite_assets</span>
                  {state.storageAccess.assetsBucket ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                </div>
                <div className="flex items-center justify-between p-2 rounded-md border border-border bg-muted/40">
                  <span className="text-xs text-foreground font-medium">workspace-drive</span>
                  {state.storageAccess.driveBucket ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Live Diagnostic Logs Stream */}
      <Card className="border-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-500" />
            Session Events & Check Results
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border border-border bg-muted/20 p-3 max-h-48 overflow-y-auto space-y-1.5 text-xs font-mono">
            {state.logs.length === 0 ? (
              <div className="text-muted-foreground py-2 text-center">No session events or completed checks yet.</div>
            ) : (
              state.logs.map((log) => (
                <div key={log.id} className="flex items-start gap-2">
                  <span className="text-muted-foreground text-[11px] shrink-0">[{log.time}]</span>
                  <span
                    className={
                      log.type === "success"
                        ? "text-emerald-500 font-semibold"
                        : log.type === "warning"
                        ? "text-amber-500"
                        : log.type === "error"
                        ? "text-destructive font-semibold"
                        : "text-foreground"
                    }
                  >
                    {log.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
