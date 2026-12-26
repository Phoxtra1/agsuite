import { corsHeaders as sdkCorsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const enc = new TextEncoder();
const corsHeaders = {
  ...sdkCorsHeaders,
  "Access-Control-Allow-Headers": `${sdkCorsHeaders["Access-Control-Allow-Headers"]}, x-amineva-client`,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer)).map((value) => value.toString(16).padStart(2, "0")).join("");
const b64 = (value: string) => btoa(value).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const unb64 = (value: string) => atob(value.replace(/-/g, "+").replace(/_/g, "/"));

function database() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
}

async function hmac(data: string) {
  const secret = Deno.env.get("SEAL_SESSION_SECRET")?.trim();
  if (!secret) throw new Error("SEAL_SESSION_SECRET is not configured");
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function getAccessCodeSecret(): { value: string; source: string } | null {
  for (const name of ["Suite_Access_Code", "SUITE_ACCESS_CODE", "SEAL_ACCESS_CODE"]) {
    const value = Deno.env.get(name)?.trim();
    if (value) return { value, source: name };
  }
  return null;
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let index = 0; index < a.length; index++) result |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return result === 0;
}

async function issueToken() {
  const payload = b64(JSON.stringify({
    aid: "suite-manager",
    pos: "System Administrator",
    exp: Date.now() + 12 * 3600_000,
  }));
  return `${payload}.${await hmac(payload)}`;
}

const SessionPayload = z.object({
  aid: z.literal("suite-manager"),
  pos: z.literal("System Administrator"),
  exp: z.number(),
});

async function verifyToken(token: unknown) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!safeEqual(await hmac(payload), signature)) return null;
  try {
    const parsed = SessionPayload.safeParse(JSON.parse(unb64(payload)));
    if (!parsed.success || parsed.data.exp <= Date.now()) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

const product = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(200),
  short_name: z.string().max(120).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.string().max(40),
  url: z.string().max(500).nullable().optional(),
  admin_url: z.string().max(500).nullable().optional(),
  category: z.string().max(120).nullable().optional(),
  sort_order: z.number().int(),
  is_public: z.boolean().optional(),
  is_external: z.boolean().optional(),
  product_type: z.string().max(40),
});

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login"), code: z.string().min(1).max(256) }),
  z.object({ action: z.literal("session"), token: z.string().min(1).max(4096) }),
  z.object({ action: z.literal("product_upsert"), token: z.string().min(1).max(4096), product }),
  z.object({ action: z.literal("product_delete"), token: z.string().min(1).max(4096), id: z.string().min(1).max(80) }),
  z.object({ action: z.literal("user_access_list"), token: z.string().min(1).max(4096), user_id: z.string().uuid() }),
  z.object({ action: z.literal("user_access_upsert"), token: z.string().min(1).max(4096), user_id: z.string().uuid(), app_id: z.string().uuid(), role: z.string().min(1).max(40) }),
  z.object({ action: z.literal("user_access_set_active"), token: z.string().min(1).max(4096), user_id: z.string().uuid(), app_id: z.string().uuid(), active: z.boolean() }),
  z.object({ action: z.literal("user_access_revoke"), token: z.string().min(1).max(4096), user_id: z.string().uuid(), app_id: z.string().uuid() }),
]);

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Invalid request." }, 405);

  let raw: unknown;
  try { raw = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return json({ error: "Invalid request." }, 400);
  const body = parsed.data;

  try {
    if (body.action === "login") {
      const accessCode = getAccessCodeSecret();
      const sessionSecret = Deno.env.get("SEAL_SESSION_SECRET")?.trim();
      const missing: string[] = [];
      if (!accessCode) missing.push("Suite_Access_Code (or SUITE_ACCESS_CODE)");
      if (!sessionSecret) missing.push("SEAL_SESSION_SECRET");
      if (missing.length > 0) {
        console.error("[seal-auth] Missing required secrets:", missing.join(", "));
        return json({ error: `Suite access is not configured. Missing secret(s): ${missing.join(", ")}.` }, 503);
      }
      if (!safeEqual(body.code.trim(), accessCode!.value)) {
        return json({ error: "Incorrect System Manager Code." }, 401);
      }
      return json({ token: await issueToken() });
    }

    if (body.action === "session") {
      const session = await verifyToken(body.token);
      return session
        ? json({ valid: true, id: session.aid, position: session.pos })
        : json({ valid: false }, 401);
    }

    if (!(await verifyToken(body.token))) {
      return json({ error: "Your admin session has expired. Sign in again." }, 401);
    }

    const adminDb = database();

    if (body.action === "product_upsert") {
      const { error } = await adminDb.from("products").upsert(
        { ...body.product, updated_at: new Date().toISOString() },
        { onConflict: "id" },
      );
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    if (body.action === "product_delete") {
      const { error } = await adminDb.from("products").delete().eq("id", body.id);
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    if (body.action === "user_access_list") {
      const { data, error } = await adminDb
        .from("user_app_access")
        .select("id, user_id, app_id, role, active, created_at")
        .eq("user_id", body.user_id)
        .order("created_at", { ascending: true });
      return error ? json({ error: error.message }, 500) : json({ ok: true, rows: data || [] });
    }

    if (body.action === "user_access_upsert") {
      const { error } = await adminDb.from("user_app_access").upsert(
        {
          user_id: body.user_id,
          app_id: body.app_id,
          role: body.role,
          active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,app_id" },
      );
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    if (body.action === "user_access_set_active") {
      const { error } = await adminDb
        .from("user_app_access")
        .update({ active: body.active, updated_at: new Date().toISOString() })
        .eq("user_id", body.user_id)
        .eq("app_id", body.app_id);
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    if (body.action === "user_access_revoke") {
      const { error } = await adminDb
        .from("user_app_access")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("user_id", body.user_id)
        .eq("app_id", body.app_id);
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    return json({ error: "Unsupported admin action." }, 400);
  } catch (error) {
    console.error("seal-auth", error);
    return json({ error: "Admin service error." }, 500);
  }
}
