import { supabase } from "@/integrations/supabase/client";

const SEAL_KEY = "__s_tk";
const LEGACY_KEYS = ["__s_em", "__s_pos", "__s_aid"];

export interface SealResult {
  success: boolean;
  error?: string;
}

interface SealResponse {
  token?: string;
  valid?: boolean;
  id?: string;
  position?: string;
  error?: string;
}

export interface SealSession {
  id: "suite-manager";
  token: string;
  email: string;
  position: "System Administrator";
}

async function callSeal(body: Record<string, unknown>): Promise<SealResponse> {
  try {
    const { data, error } = await supabase.functions.invoke("seal-auth", { body });
    if (error) {
      let message = "Could not reach the administrator security service.";
      try {
        const payload = await (error as any).context?.json?.();
        if (payload?.error) message = payload.error;
      } catch {
        // Keep the safe default error message.
      }
      return { error: message };
    }
    return data ?? {};
  } catch {
    return { error: "Could not reach the administrator security service." };
  }
}

export function getSealToken(): string | null {
  try {
    return sessionStorage.getItem(SEAL_KEY);
  } catch {
    return null;
  }
}

export function getSealSession(): SealSession | null {
  const token = getSealToken();
  if (!token) return null;
  return {
    id: "suite-manager",
    token,
    email: "Administrator",
    position: "System Administrator",
  };
}

export function setSealSession(token: string): void {
  try {
    clearSealSession();
    sessionStorage.setItem(SEAL_KEY, token);
  } catch {
    // Storage may be unavailable.
  }
}

export function clearSealSession(): void {
  try {
    sessionStorage.removeItem(SEAL_KEY);
    localStorage.removeItem(SEAL_KEY);
    LEGACY_KEYS.forEach((key) => {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    });
  } catch {
    // Storage may be unavailable.
  }
}

export function isSealAuthenticated(): boolean {
  return !!getSealToken();
}

export async function verifySealCode(code: string): Promise<SealResult> {
  clearSealSession();
  const normalizedCode = code.trim();

  if (!normalizedCode || normalizedCode.length > 256) {
    return {
      success: false,
      error: "Enter the administrator access code (maximum 256 characters).",
    };
  }

  if (!/^[a-z0-9]+$/i.test(normalizedCode)) {
    return {
      success: false,
      error: "Enter an alphanumeric System Manager Code.",
    };
  }

  const data = await callSeal({ action: "login", code: normalizedCode });
  if (data.error || !data.token) {
    return {
      success: false,
      error: data.error || "The access code was not accepted.",
    };
  }

  setSealSession(data.token);
  if (!getSealToken()) {
    return {
      success: false,
      error: "Unable to save the administrator session.",
    };
  }
  return { success: true };
}

/** Backwards-compatible name for existing Suite access callers and tests. */
export async function verifySuiteAccessCode(code: string): Promise<SealResult> {
  return verifySealCode(code);
}

export async function validateSealSession(): Promise<boolean> {
  const token = getSealToken();
  if (!token) return false;

  const data = await callSeal({ action: "session", token });
  if (!data.valid) {
    clearSealSession();
    return false;
  }
  return true;
}

export async function sealProductAction(
  action: "product_upsert" | "product_delete",
  payload: Record<string, unknown>,
): Promise<SealResult> {
  const token = getSealToken();
  if (!token) {
    return { success: false, error: "Administrator session required." };
  }

  const data = await callSeal({ action, token, ...payload });
  if (data.error) return { success: false, error: data.error };
  return { success: true };
}
