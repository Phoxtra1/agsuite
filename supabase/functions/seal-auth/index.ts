import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const SESSION_SECRET = Deno.env.get("SEAL_SESSION_SECRET") ?? "";
const BOOTSTRAP_SECRET = Deno.env.get("SEAL_BOOTSTRAP_SECRET") ?? "";
const enc = new TextEncoder();
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=+$/, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}
function fromBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
}
function randomSalt(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
}

async function hashCode(salt: string, code: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: 310000, hash: "SHA-256" },
    key,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}

async function sign(payload: string): Promise<string> {
  if (!SESSION_SECRET) throw new Error("SEAL_SESSION_SECRET is not configured.");
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return toBase64Url(new Uint8Array(signature));
}

async function issueToken(sessionVersion: number): Promise<string> {
  const payload = toBase64Url(enc.encode(JSON.stringify({
    scope: "seal-admin",
    sv: sessionVersion,
    exp: Date.now() + SESSION_TTL_MS,
  })));
  return payload + "." + await sign(payload);
}

async function getConfig() {
  const { data, error } = await db.from("seal_admin_config")
    .select("code_salt,code_hash,failed_attempts,locked_until,session_version")
    .eq("id", true)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function verifyToken(token: unknown): Promise<boolean> {
  if (typeof token !== "string" || !token.includes(".") || !SESSION_SECRET) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || !safeEqual(await sign(payload), signature)) return false;
  try {
    const claims = JSON.parse(fromBase64Url(payload));
    if (claims.scope !== "seal-admin" || !Number.isInteger(claims.sv) || claims.exp <= Date.now()) return false;
    const config = await getConfig();
    return !!config && config.session_version === claims.sv;
  } catch {
    return false;
  }
}

const Product = z.object({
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
  z.object({ action: z.literal("status") }),
  z.object({
    action: z.literal("setup"),
    bootstrapSecret: z.string().min(24).max(512),
    code: z.string().min(12).max(256),
  }),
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
    if (body.action === "status") {
      const config = await getConfig();
      return json({
        setupOpen: !config,
        setupReady: !config && BOOTSTRAP_SECRET.length >= 24 && SESSION_SECRET.length >= 32,
      });
    }

    if (body.action === "setup") {
      if (BOOTSTRAP_SECRET.length < 24 || SESSION_SECRET.length < 32) {
        return json({ error: "Administrator setup is not configured on the server." }, 503);
      }
      if (!safeEqual(body.bootstrapSecret, BOOTSTRAP_SECRET)) {
        return json({ error: "The one-time setup key was not accepted." }, 403);
      }
      if (body.code.trim().length < 12) return json({ error: "Choose an access code with at least 12 characters." }, 400);

      const existing = await getConfig();
      if (existing) return json({ error: "Administrator access has already been configured." }, 409);

      const salt = randomSalt();
      const codeHash = await hashCode(salt, body.code);
      const { error } = await db.from("seal_admin_config").insert({
        id: true,
        code_salt: salt,
        code_hash: codeHash,
        failed_attempts: 0,
        session_version: 1,
      });
      if (error) {
        if (error.code === "23505") return json({ error: "Administrator access has already been configured." }, 409);
        console.error("SEAL setup database error", error);
        return json({ error: "Could not save administrator access." }, 500);
      }
      return json({ token: await issueToken(1) });
    }

    if (body.action === "login") {
      if (SESSION_SECRET.length < 32) return json({ error: "Administrator security service is not configured." }, 503);
      const config = await getConfig();
      if (!config) return json({ error: "Administrator setup has not been completed." }, 409);
      if (config.locked_until && new Date(config.locked_until).getTime() > Date.now()) {
        return json({ error: "Too many failed attempts. Try again after the temporary lockout." }, 429);
      }

      const suppliedHash = await hashCode(config.code_salt, body.code);
      if (!safeEqual(suppliedHash, config.code_hash)) {
        const attempts = (config.failed_attempts ?? 0) + 1;
        await db.from("seal_admin_config").update({
          failed_attempts: attempts >= 5 ? 0 : attempts,
          locked_until: attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
        }).eq("id", true);
        return json({ error: "The administrator access code was not accepted." }, 401);
      }

      await db.from("seal_admin_config").update({
        failed_attempts: 0,
        locked_until: null,
      }).eq("id", true);
      return json({ token: await issueToken(config.session_version) });
    }

    if (body.action === "session") {
      return await verifyToken(body.token)
        ? json({ valid: true })
        : json({ valid: false }, 401);
    }

    if (!(await verifyToken(body.token))) {
      return json({ error: "Administrator session expired. Enter the access code again." }, 401);
    }

    if (body.action === "product_upsert") {
      const { error } = await db.from("products").upsert(
        { ...body.product, updated_at: new Date().toISOString() },
        { onConflict: "id" },
      );
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    if (body.action === "product_delete") {
      const { error } = await db.from("products").delete().eq("id", body.id);
      return error ? json({ error: error.message }, 500) : json({ ok: true });
    }

    return json({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("SEAL administrator service error", error);
    return json({ error: "Administrator security service error." }, 500);
  }
});
