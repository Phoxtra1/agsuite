import { createClient } from "@supabase/supabase-js";

/**
 * AG Suite's canonical backend.
 * This public publishable key is intentionally used by browser clients; all
 * access is still governed by Supabase Auth and the database's RLS policies.
 * Do not put a Supabase secret/service-role key in this file.
 */
const supabaseUrl = "https://pdlrkarvmwttunmnxrgo.supabase.co";
const supabasePublishableKey = "sb_publishable_RBb32dwm7gJJ2d5aMdS4wg_sZrXii5V";

export const isSupabaseConfigured = true;

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: {
    headers: { "X-Amineva-Client": "Amineva-Global" },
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
