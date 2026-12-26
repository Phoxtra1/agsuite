/**
 * Login device alert — fires after successful sign-in to detect new devices.
 * Non-blocking: failures are silently logged, never interrupting the user.
 */

import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";

/** Generate a simple device fingerprint from browser properties */
function getDeviceFingerprint(): string {
  const parts = [
    navigator.userAgent,
    navigator.language,
    screen.width + "x" + screen.height,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ];
  
  let hash = 0;
  const str = parts.join("|");
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return `fp_${Math.abs(hash).toString(36)}`;
}

/** Call after successful login to record/check the device in Supabase login_devices (non-blocking). */
export async function checkLoginDevice(): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.id) return;

    const fingerprint = getDeviceFingerprint();
    const now = new Date().toISOString();

    const { data: existing } = await supabase
      .from("login_devices")
      .select("id")
      .eq("user_id", user.id)
      .eq("device_fingerprint", fingerprint)
      .maybeSingle();

    if (existing?.id) {
      await supabase
        .from("login_devices")
        .update({ last_seen_at: now, user_agent: navigator.userAgent })
        .eq("id", existing.id)
        .eq("user_id", user.id);
    } else {
      await supabase.from("login_devices").insert({
        user_id: user.id,
        device_fingerprint: fingerprint,
        user_agent: navigator.userAgent,
        first_seen_at: now,
        last_seen_at: now,
      });
    }
  } catch (err) {
    // Non-blocking — don't disrupt the login flow
    console.warn("[loginAlert] Device check failed (non-blocking):", err);
  }
}
