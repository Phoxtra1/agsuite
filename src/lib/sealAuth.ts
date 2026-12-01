import { supabase } from "@/integrations/supabase/client";

/**
 * Seal Auth — admin sign-in. Admin IDs and hashed PINs live only on Lovable
 * Cloud; the browser stores just the signed session token the server issues.
 */
const SEAL_KEY = "__s_tk";
const SEAL_EMAIL_KEY = "__s_em";
const SEAL_POSITION_KEY = "__s_pos";
const SEAL_ADMIN_ID_KEY = "__s_aid";

export interface AdminCredential {
  id: string;
  recoveryId: string;
  position: string;
  pin: string;
  createdAt: string;
}

async function callSeal(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke("seal-auth", { body });
  if (error) {
    let message = "Could not reach the admin service.";
    try { const ctx = await (error as any).context?.json?.(); if (ctx?.error) message = ctx.error; } catch { /* keep default */ }
    return { error: message };
  }
  return data ?? {};
}

const aliasFor = (position: string) => `${position.toLowerCase().replace(/[^a-z0-9]/g, ".")}@amineva.com`;

function acceptSession(data: any): AdminCredential {
  const c = data.credential;
  setSealSession(data.token, aliasFor(c.position), c.position, c.id);
  return { id: c.id, recoveryId: c.recoveryId, position: c.position, pin: "", createdAt: c.createdAt };
}

export function getSealToken(): string | null {
  return getSealSession()?.token ?? null;
}

export function getSealSession(): { token: string; email: string; position?: string; id?: string } | null {
  const token = sessionStorage.getItem(SEAL_KEY) || localStorage.getItem(SEAL_KEY);
  const email = sessionStorage.getItem(SEAL_EMAIL_KEY) || localStorage.getItem(SEAL_EMAIL_KEY);
  const position = sessionStorage.getItem(SEAL_POSITION_KEY) || localStorage.getItem(SEAL_POSITION_KEY) || undefined;
  const id = sessionStorage.getItem(SEAL_ADMIN_ID_KEY) || localStorage.getItem(SEAL_ADMIN_ID_KEY) || undefined;
  if (token && email) return { token, email, position, id };
  return null;
}

export function setSealSession(token: string, email: string, position?: string, id?: string) {
  sessionStorage.setItem(SEAL_KEY, token);
  sessionStorage.setItem(SEAL_EMAIL_KEY, email);
  localStorage.setItem(SEAL_KEY, token);
  localStorage.setItem(SEAL_EMAIL_KEY, email);
  if (position) {
    sessionStorage.setItem(SEAL_POSITION_KEY, position);
    localStorage.setItem(SEAL_POSITION_KEY, position);
  }
  if (id) {
    sessionStorage.setItem(SEAL_ADMIN_ID_KEY, id);
    localStorage.setItem(SEAL_ADMIN_ID_KEY, id);
  }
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
  return !!getSealSession();
}

export async function isSealSetupOpen(): Promise<boolean> {
  const data = await callSeal({ action: "status" });
  return !!data?.setupOpen;
}

/** Confirms the stored admin session with the server; clears it when invalid. */
export async function validateSealSession(): Promise<boolean> {
  const token = getSealToken();
  if (!token) return false;
  const data = await callSeal({ action: "session", token });
  if (!data?.valid) { clearSealSession(); return false; }
  return true;
}

export async function createAdminCredential(
  position: string,
  pin: string
): Promise<{ success: boolean; credential?: AdminCredential; error?: string }> {
  const cleanPin = pin.trim();
  if (!/^\d{4,12}$/.test(cleanPin)) return { success: false, error: "PIN must be 4–12 digits." };
  const data = await callSeal({ action: "create", position: position.trim() || "System Administrator", pin: cleanPin, token: getSealToken() ?? undefined });
  if (data?.error || !data?.token) return { success: false, error: data?.error || "Could not create credential." };
  return { success: true, credential: acceptSession(data) };
}

export async function verifyAdminCredentials(
  idOrRecoveryId: string,
  pin: string
): Promise<{ success: boolean; credential?: AdminCredential; error?: string }> {
  const cleanId = idOrRecoveryId.trim().toUpperCase();
  const cleanPin = pin.trim();
  if (!cleanId) return { success: false, error: "Please enter an Admin ID or Recovery ID." };
  if (!/^\d{4,12}$/.test(cleanPin)) return { success: false, error: "Please enter your 4–12 digit PIN." };
  clearSealSession();
  const data = await callSeal({ action: "login", id: cleanId, pin: cleanPin });
  if (data?.error || !data?.token) return { success: false, error: data?.error || "Unrecognised Admin ID or PIN." };
  return { success: true, credential: acceptSession(data) };
}

/** Email code sign-in is retired; Admin ID and PIN are the only Seal method. */
export async function requestSealOTP(_email: string): Promise<{ success: boolean; error?: string }> {
  return { success: false, error: "Use your Admin ID and PIN to sign in." };
}

export async function verifySealOTP(_email: string, _code: string): Promise<{ success: boolean; error?: string }> {
  return { success: false, error: "Use your Admin ID and PIN to sign in." };
}
