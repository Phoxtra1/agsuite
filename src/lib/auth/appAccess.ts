import { supabase } from "@/integrations/supabase/client";

export interface AppAccess {
  allowed: boolean;
  appId?: string;
  appSlug: string;
  role?: string;
  permissions?: Record<string, unknown>;
}

/** Authorization is resolved only from the active Supabase account's app grant. */
export async function loadAppAccess(userId: string, appSlug: string): Promise<AppAccess> {
  if (!userId || !appSlug) return { allowed: false, appSlug };

  try {
    const { data: app, error: appError } = await supabase
      .from("applications")
      .select("id, app_slug, status")
      .eq("app_slug", appSlug)
      .eq("status", "active")
      .maybeSingle();

    if (appError || !app) {
      if (appError) console.error("[appAccess] Application lookup failed:", appError);
      return { allowed: false, appSlug };
    }

    const { data: grant, error: grantError } = await supabase
      .from("user_app_access")
      .select("app_id, role, permissions, active")
      .eq("user_id", userId)
      .eq("app_id", app.id)
      .maybeSingle();

    if (grantError) {
      console.error("[appAccess] Access grant lookup failed:", grantError);
      return { allowed: false, appSlug, appId: app.id };
    }

    if (!grant || grant.active !== true) {
      return { allowed: false, appSlug, appId: app.id };
    }

    return {
      allowed: true,
      appSlug,
      appId: app.id,
      role: grant.role || "user",
      permissions: grant.permissions || {},
    };
  } catch (error) {
    console.error("[appAccess] Supabase authorization lookup failed:", error);
    return { allowed: false, appSlug };
  }
}
