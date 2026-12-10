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
  const secret = Deno.env.get("SEAL_SESSION_SECRET");
  if (!secret) throw new Error("SEAL_SESSION_SECRET is not configured");
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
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
  z.object({ action: z.literal("login"), code: z.string().regex(/^[A-Za-z0-9]{1,128}$/) }),
  z.object({ action: z.literal("session"), token: z.string().min(1).max(4096) }),
  z.object({ action: z.literal("product_upsert"), token: z.string().min(1).max(4096), product }),
  z.object({ action: z.literal("product_delete"), token: z.string().min(1).max(4096), id: z.string().min(1).max(80) }),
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
      const accessCode = Deno.env.get("SUITE_ACCESS_CODE");
      if (!accessCode || !Deno.env.get("SEAL_SESSION_SECRET")) {
        return json({ error: "Suite access is not configured." }, 503);
      }
      if (!safeEqual(body.code, accessCode)) {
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

    if (body.action === "product_upsert") {
      const { error } = await database().from("products").upsert(
        { ...body.product, updated_at: new Date().toISOString() },
        { onConflict: "id" },
      );
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    const { error } = await database().from("products").delete().eq("id", body.id);
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  } catch (error) {
    console.error("seal-auth", error);
    return json({ error: "Admin service error." }, 500);
  }
}
