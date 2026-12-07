import { supabase } from "@/integrations/supabase/client";

/** The browser stores only the signed, expiring session issued by seal-auth. */
const SEAL_KEY = "__s_tk";
const SEAL_EMAIL_KEY = "__s_em";
const SEAL_POSITION_KEY = "__s_pos";
const SEAL_ADMIN_ID_KEY = "__s_aid";

export interface SealSession {
  token: string;
  email: string;
  position?: string;
  id?: string;
}

async function callSeal(body: Record<string, unknown>): Promise<any> {
  try {
    const { data, error } = await supabase.functions.invoke("seal-auth", { body });
    if (error) {
      let message = (error as any).context?.status === 401
        ? "Incorrect System Manager Code."
        : "Could not verify the access code. Please try again.";
      try {
        const context = await (error as any).context?.json?.();
        if (context?.error) message = context.error;
      } catch { /* Keep the generic verification error. */ }
      return { error: message };
    }
    return data ?? {};
  } catch {
    return { error: "Could not reach the verification service. Please try again." };
  }
}

export function getSealToken(): string | null {
  return getSealSession()?.token ?? null;
}

export function getSealSession(): SealSession | null {
  const token = sessionStorage.getItem(SEAL_KEY);
  const email = sessionStorage.getItem(SEAL_EMAIL_KEY);
  if (!token || !email) return null;
  return {
    token,
    email,
    position: sessionStorage.getItem(SEAL_POSITION_KEY) || undefined,
    id: sessionStorage.getItem(SEAL_ADMIN_ID_KEY) || undefined,
  };
}

export function setSealSession(token: string, email: string, position?: string, id?: string) {
  sessionStorage.setItem(SEAL_KEY, token);
  sessionStorage.setItem(SEAL_EMAIL_KEY, email);
  if (position) sessionStorage.setItem(SEAL_POSITION_KEY, position);
  if (id) sessionStorage.setItem(SEAL_ADMIN_ID_KEY, id);
}

export function clearSealSession() {
  sessionStorage.removeItem(SEAL_KEY);
  sessionStorage.removeItem(SEAL_EMAIL_KEY);
  sessionStorage.removeItem(SEAL_POSITION_KEY);
  sessionStorage.removeItem(SEAL_ADMIN_ID_KEY);
  localStorage.removeItem(SEAL_KEY);
  localStorage.removeItem(SEAL_EMAIL_KEY);
  localStorage.removeItem(SEAL_POSITION_KEY);
  localStorage.removeItem(SEAL_ADMIN_ID_KEY);
}

export function isSealAuthenticated(): boolean {
  return Boolean(getSealSession());
}

/** Confirms the stored administrator session with seal-auth on every check. */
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

export async function verifySuiteAccessCode(
  code: string,
): Promise<{ success: boolean; error?: string }> {
  const cleanCode = code.trim();
  if (!/^[A-Za-z0-9]+$/.test(cleanCode)) {
    return { success: false, error: "Enter an alphanumeric System Manager Code." };
  }

  clearSealSession();
  const data = await callSeal({ action: "access", code: cleanCode });
  if (data?.error || !data?.token) {
    return { success: false, error: data?.error || "Verification failed. Please try again." };
  }

  setSealSession(data.token, "system.manager@amineva.com", "System Administrator", "suite-manager");
  return { success: true };
}
