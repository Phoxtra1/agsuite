import { supabase } from "@/integrations/supabase/client";

const SEAL_KEY = "__s_tk";
const LEGACY_KEYS = ["__s_em", "__s_pos", "__s_aid"];

export interface SealResult {
  success: boolean;
  error?: string;
}

async function callSeal(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke("seal-auth", { body });
  if (error) {
    let message = "Could not reach the administrator security service.";
    try {
      const context = (error as any).context;
      const payload = await context?.json?.();
      if (payload?.error) message = payload.error;
    } catch { /* use the safe default */ }
    return { error: message };
  }
  return data ?? {};
}

export function getSealToken(): string | null {
  try { return sessionStorage.getItem(SEAL_KEY); } catch { return null; }
}

export function getSealSession(): { token: string; email: string; position: string } | null {
  const token = getSealToken();
  return token ? { token, email: "administrator", position: "System Administrator" } : null;
}

export function setSealSession(token: string) {
  clearSealSession();
  sessionStorage.setItem(SEAL_KEY, token);
}

export function clearSealSession() {
  try {
    sessionStorage.removeItem(SEAL_KEY);
    LEGACY_KEYS.forEach((key) => {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    });
    localStorage.removeItem(SEAL_KEY);
  } catch { /* storage may be unavailable */ }
}

export function isSealAuthenticated(): boolean {
  return !!getSealToken();
}

export async function getSealSetupStatus(): Promise<{ setupOpen: boolean; setupReady: boolean; error?: string }> {
  const data = await callSeal({ action: "status" });
  if (data?.error) return { setupOpen: false, setupReady: false, error: data.error };
  return {
    setupOpen: !!data?.setupOpen,
    setupReady: !!data?.setupReady,
  };
}

export async function configureSealCode(
  bootstrapSecret: string,
  code: string
): Promise<SealResult> {
  const data = await callSeal({ action: "setup", bootstrapSecret, code });
  if (data?.error || !data?.token) return { success: false, error: data?.error || "Administrator setup failed." };
  setSealSession(data.token);
  return { success: true };
}

export async function verifySealCode(code: string): Promise<SealResult> {
  clearSealSession();
  const data = await callSeal({ action: "login", code });
  if (data?.error || !data?.token) return { success: false, error: data?.error || "The access code was not accepted." };
  setSealSession(data.token);
  return { success: true };
}

/** Validate the signed server session before granting access to protected Suite routes. */
export async function validateSealSession(): Promise<boolean> {
  const token = getSealToken();
  if (!token) return false;
  const data = await callSeal({ action: "session", token });
  if (!data?.valid) {
    clearSealSession();
    return false;
  }
  return true;
}

export async function sealProductAction(
  action: "product_upsert" | "product_delete",
  payload: Record<string, unknown>
): Promise<SealResult> {
  const token = getSealToken();
  if (!token) return { success: false, error: "Administrator session required." };
  const data = await callSeal({ action, token, ...payload });
  if (data?.error) return { success: false, error: data.error };
  return { success: true };
}
