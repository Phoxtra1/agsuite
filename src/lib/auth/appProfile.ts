import { supabase } from "@/integrations/supabase/client";

export interface AppProfile {
  id: string;
  user_id: string;
  app_id: string;
  display_name: string | null;
  avatar_url: string | null;
  role: string;
  status: string;
  metadata: Record<string, unknown>;
}

export async function loadAppProfile(
  userId: string,
  appId: string
): Promise<AppProfile | null> {
  if (!userId || !appId) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, user_id, app_id, display_name, avatar_url, role, status, metadata")
    .eq("user_id", userId)
    .eq("app_id", appId)
    .maybeSingle();

  if (error) {
    console.error("[appProfile] Supabase profile lookup failed:", error);
    return null;
  }

  return data ? {
    id: data.id,
    user_id: data.user_id,
    app_id: data.app_id,
    display_name: data.display_name,
    avatar_url: data.avatar_url,
    role: data.role || "user",
    status: data.status || "active",
    metadata: (data.metadata as Record<string, unknown>) || {},
  } : null;
}
