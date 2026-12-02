import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const SECRET = Deno.env.get("SEAL_SESSION_SECRET")!;
const enc = new TextEncoder();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const b64 = (s: string) => btoa(s).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const unb64 = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

async function hashPin(salt: string, pin: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return "pbkdf2$" + hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(salt), iterations: 120000, hash: "SHA-256" }, key, 256));
}
async function legacyHash(salt: string, pin: string) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(`${salt}${pin}`))); }
async function hmac(data: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
function safeEqual(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
async function issueToken(adminId: string, position: string) {
  const payload = b64(JSON.stringify({ aid: adminId, pos: position, exp: Date.now() + 12 * 3600_000 }));
  return `${payload}.${await hmac(payload)}`;
}
async function verifyToken(token: unknown) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!safeEqual(await hmac(payload), sig || "")) return null;
  try { const data = JSON.parse(unb64(payload)); if (data.exp < Date.now()) return null;
    const { data: row } = await db.from("admin_credentials").select("admin_id,active").eq("admin_id", data.aid).maybeSingle();
    return row?.active ? data : null; } catch { return null; }
}
const rand = (n: number) => { const c = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const a = crypto.getRandomValues(new Uint8Array(n)); return Array.from(a, (x) => c[x % c.length]).join(""); };

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("login"), id: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/), pin: z.string().regex(/^\d{4,12}$/) }),
  z.object({ action: z.literal("create"), position: z.string().trim().max(120).optional(), pin: z.string().regex(/^\d{4,12}$/), token: z.string().optional() }),
  z.object({ action: z.literal("session"), token: z.string() }),
  z.object({ action: z.literal("product_upsert"), token: z.string(), product: z.object({ id: z.string().min(1).max(80), name: z.string().min(1).max(200), short_name: z.string().max(120).nullable().optional(), description: z.string().max(2000).nullable().optional(), status: z.string().max(40), url: z.string().max(500).nullable().optional(), admin_url: z.string().max(500).nullable().optional(), category: z.string().max(120).nullable().optional(), sort_order: z.number().int(), is_public: z.boolean().optional(), is_external: z.boolean().optional(), product_type: z.string().max(40) }) }),
  z.object({ action: z.literal("product_delete"), token: z.string(), id: z.string().min(1).max(80) }),
]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  let raw: unknown; try { raw = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return json({ error: "Invalid request." }, 400);
  const body = parsed.data;
  try {
    if (body.action === "status") {
      const { count } = await db.from("admin_credentials").select("id", { count: "exact", head: true }).eq("active", true);
      return json({ setupOpen: (count ?? 0) === 0 });
    }
    if (body.action === "session") { const s = await verifyToken(body.token); return s ? json({ valid: true, id: s.aid, position: s.pos }) : json({ valid: false }, 401); }
    if (body.action === "login") {
      const id = body.id.toUpperCase();
      const { data: row } = await db.from("admin_credentials").select("*").or(`admin_id.eq.${id},recovery_id.eq.${id}`).eq("active", true).maybeSingle();
      if (!row) return json({ error: "Unrecognised Admin ID or PIN." }, 401);
      if (row.locked_until && new Date(row.locked_until) > new Date()) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
      const ok = row.pin_hash.startsWith("pbkdf2$") ? safeEqual(await hashPin(row.pin_salt, body.pin), row.pin_hash) : safeEqual(await legacyHash(row.pin_salt, body.pin), row.pin_hash);
      if (!ok) {
        const attempts = (row.failed_attempts ?? 0) + 1;
        await db.from("admin_credentials").update({ failed_attempts: attempts >= 5 ? 0 : attempts, locked_until: attempts >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null }).eq("id", row.id);
        return json({ error: "Unrecognised Admin ID or PIN." }, 401);
      }
      const upgrade = row.pin_hash.startsWith("pbkdf2$") ? {} : { pin_hash: await hashPin(row.pin_salt, body.pin) };
      await db.from("admin_credentials").update({ ...upgrade, failed_attempts: 0, locked_until: null, last_login_at: new Date().toISOString() }).eq("id", row.id);
      return json({ token: await issueToken(row.admin_id, row.position), credential: { id: row.admin_id, recoveryId: row.recovery_id, position: row.position, createdAt: row.created_at } });
    }
    if (body.action === "create") {
      const { count } = await db.from("admin_credentials").select("id", { count: "exact", head: true }).eq("active", true);
      if ((count ?? 0) > 0 && !(await verifyToken(body.token))) return json({ error: "Sign in as an existing administrator to create another Admin ID." }, 403);
      const position = body.position || "System Administrator";
      const salt = rand(24);
      const row = { admin_id: `SM-${rand(3)}-${rand(4)}`, recovery_id: `RC-${rand(3)}-${rand(3)}`, position, pin_salt: salt, pin_hash: await hashPin(salt, body.pin), active: true, failed_attempts: 0 };
      const { data, error } = await db.from("admin_credentials").insert(row).select("admin_id,recovery_id,position,created_at").single();
      if (error) return json({ error: "Could not save the Admin ID." }, 500);
      return json({ token: await issueToken(data.admin_id, data.position), credential: { id: data.admin_id, recoveryId: data.recovery_id, position: data.position, createdAt: data.created_at } });
    }
    if (!(await verifyToken(body.token))) return json({ error: "Your admin session has expired. Sign in again." }, 401);
    if (body.action === "product_upsert") {
      const { error } = await db.from("products").upsert({ ...body.product, updated_at: new Date().toISOString() }, { onConflict: "id" });
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }
    const { error } = await db.from("products").delete().eq("id", body.id);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  } catch (e) {
    console.error("seal-auth", e);
    return json({ error: "Admin service error." }, 500);
  }
});
