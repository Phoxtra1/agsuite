import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders as sdkCorsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const corsHeaders = {
  ...sdkCorsHeaders,
  "Access-Control-Allow-Headers": `${sdkCorsHeaders["Access-Control-Allow-Headers"]}, x-amineva-client`,
};
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const RequestBody = z.object({
  action: z.literal("resolve"),
  token: z.string().regex(/^[a-f0-9]{64}$/i),
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return respond({ error: "Invalid request." }, 400);
  }

  const parsed = RequestBody.safeParse(raw);
  if (!parsed.success) return respond({ error: "Invalid or expired share link." }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return respond({ error: "Drive sharing is not configured." }, 503);

  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: share, error: shareError } = await admin
      .from("drive_shares")
      .select("id, file_id, access, expires_at")
      .eq("token", parsed.data.token)
      .maybeSingle();

    if (shareError || !share) return respond({ error: "This share link is invalid or has been revoked." }, 404);
    if (share.expires_at && Date.parse(share.expires_at) <= Date.now()) {
      return respond({ error: "This share link has expired." }, 410);
    }

    const { data: file, error: fileError } = await admin
      .from("drive_files")
      .select("id, name, kind, mime_type, size_bytes, storage_path")
      .eq("id", share.file_id)
      .maybeSingle();

    if (fileError || !file) return respond({ error: "The shared file is no longer available." }, 404);
    if (file.kind !== "upload" || !file.storage_path) {
      return respond({ error: "This share link refers to a Workspace document. Use that document's own share link." }, 409);
    }

    const { data: signed, error: signedError } = await admin.storage
      .from("workspace-drive")
      .createSignedUrl(file.storage_path, 600);

    if (signedError || !signed?.signedUrl) {
      console.error("[drive-share] Signed URL creation failed", signedError);
      return respond({ error: "The shared file could not be opened." }, 500);
    }

    return respond({
      ok: true,
      file: {
        id: file.id,
        name: file.name,
        mime_type: file.mime_type,
        size_bytes: file.size_bytes,
        access: share.access,
        download_url: signed.signedUrl,
        url_expires_in: 600,
      },
    });
  } catch (error) {
    console.error("[drive-share] Unexpected error", error);
    return respond({ error: "Drive sharing service failed." }, 500);
  }
});
