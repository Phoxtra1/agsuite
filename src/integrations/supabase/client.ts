import { createClient } from "@supabase/supabase-js";

/**
 * AG Suite's canonical backend.
 * This public publishable key is intentionally used by browser clients; all
 * access is still governed by Supabase Auth and the database's RLS policies.
 * Do not put a Supabase secret/service-role key in this file.
 */
export const supabaseUrl = "https://pdlrkarvmwttunmnxrgo.supabase.co";
const supabasePublishableKey = "sb_publishable_RBb32dwm7gJJ2d5aMdS4wg_sZrXii5V";

export const isSupabaseConfigured = true;

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export function assertSupabaseConfigured(): void {
  // The target project is bound directly in this client; this guard remains
  // for backwards-compatible callers.
  if (!isSupabaseConfigured) {
    throw new Error("The AG Suite Supabase backend is not configured.");
  }
}

export default supabase;


/**
 * Checks whether the hosted Supabase Auth endpoint can be reached independently
 * of a password sign-in request. A 5xx response means the server answered but
 * reported an outage; a rejected fetch means the browser received no response.
 */
export type AuthServiceReachability = "available" | "server-error" | "unreachable";

export async function checkSupabaseAuthService(
  timeoutMs = 4000
): Promise<AuthServiceReachability> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/health`, {
      method: "GET",
      headers: { apikey: supabasePublishableKey },
      cache: "no-store",
      signal: controller.signal,
    });

    return response.status >= 500 ? "server-error" : "available";
  } catch {
    return "unreachable";
  } finally {
    clearTimeout(timeoutId);
  }
}
