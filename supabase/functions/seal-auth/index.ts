import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ADMIN_CODE = Deno.env.get("SEAL_ADMIN_CODE") ?? "";
const SESSION_SECRET = Deno.env.get("SEAL_SESSION_SECRET") ?? "";
const enc = new TextEncoder();
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const attempts = new Map<string, { count: number; lockedUntil: number }>();

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function b64url(bytes: Uint8Array): string {
  let binary = ""; bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function unb64url(value: string): string {
  const v = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(v + "=".repeat((4 - v.length % 4) % 4));
}
async function sign(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payload))));
}
async function issueToken(): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ scope: "seal-admin", exp: Date.now() + SESSION_TTL_MS })));
  return payload + "." + await sign(payload);
}
async function verifyToken(token: unknown): Promise<boolean> {
  if (typeof token !== "string" || !SESSION_SECRET || token.split(".").length !== 2) return false;
  const [payload, signature] = token.split(".");
  if (!safeEqual(await sign(payload), signature)) return false;
  try {
    const claims = JSON.parse(unb64url(payload));
    return claims.scope === "seal-admin" && Number.isFinite(claims.exp) && claims.exp > Date.now();
  } catch { return false; }
}

const Product = z.object({
  id: z.string().min(1).max(80), name: z.string().min(1).max(200),
  short_name: z.string().max(120).nullable().optional(), description: z.string().max(2000).nullable().optional(),
  status: z.string().max(40), url: z.string().max(500).nullable().optional(),
  admin_url: z.string().max(500).nullable().optional(), category: z.string().max(120).nullable().optional(),
  sort_order: z.number().int(), is_public: z.boolean().optional(), is_external: z.boolean().optional(),
  product_type: z.string().max(40),
});
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login"), code: z.string().min(1).max(256) }),
  z.object({ action: z.literal("session"), token: z.string().min(1) }),
  z.object({ action: z.literal("product_upsert"), token: z.string().min(1), product: Product }),
  z.object({ action: z.literal("product_delete"), token: z.string().min(1), id: z.string().min(1).max(80) }),
]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let raw: unknown;
  try { raw = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return json({ error: "Invalid request." }, 400);
  const body = parsed.data;
  try {
    if (body.action === "login") {
      if (ADMIN_CODE.length < 12 || SESSION_SECRET.length < 32) return json({ error: "Administrator security is not configured on the server." }, 503);
      const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      const ip = forwarded.slice(0, 80);
      const state = attempts.get(ip) ?? { count: 0, lockedUntil: 0 };
      if (state.lockedUntil > Date.now()) return json({ error: "Too many failed attempts. Try again later." }, 429);
      if (!safeEqual(body.code, ADMIN_CODE)) {
        state.count++;
        if (state.count >= 5) { state.count = 0; state.lockedUntil = Date.now() + 15 * 60 * 1000; }
        attempts.set(ip, state);
        return json({ error: "The administrator access code was not accepted." }, 401);
      }
      attempts.delete(ip);
      return json({ token: await issueToken() });
    }
    if (body.action === "session") return await verifyToken(body.token) ? json({ valid: true }) : json({ valid: false }, 401);
    if (!(await verifyToken(body.token))) return json({ error: "Administrator session expired. Enter the access code again." }, 401);
    if (body.action === "product_upsert") {
      const { error } = await db.from("products").upsert({ ...body.product, updated_at: new Date().toISOString() }, { onConflict: "id" });
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }
    if (body.action === "product_delete") {
      const { error } = await db.from("products").delete().eq("id", body.id);
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }
    return json({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("SEAL security service error", error);
    return json({ error: "Administrator security service error." }, 500);
  }
});
