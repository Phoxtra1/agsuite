const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const rateBuckets = new Map<string, { start: number; count: number }>();

function allowRequest(ip: string): boolean {
  const now = Date.now();
  const current = rateBuckets.get(ip);
  if (!current || now - current.start > 60_000) {
    rateBuckets.set(ip, { start: now, count: 1 });
    if (rateBuckets.size > 4000) {
      for (const [key, value] of rateBuckets) {
        if (now - value.start > 60_000) rateBuckets.delete(key);
      }
    }
    return true;
  }
  if (current.count >= 8) return false;
  current.count += 1;
  return true;
}

const TTS_MODEL = "gemini-3.8-flash-tts";
const VOICE_DISPLAY_NAME = "Dipa West African English";
const VOICE_DESCRIPTION =
  "A warm, clear, confident adult English-speaking voice with a natural Ghanaian English accent from West Africa. " +
  "Use authentic Ghanaian English pronunciation, intonation, vowel quality, and conversational cadence. " +
  "Sound polished, approachable, intelligent, and calm, like a knowledgeable professional speaking naturally in Ghana. " +
  "Avoid exaggerated or caricatured features, and do not sound British or American.";

let cachedVoiceId: string | null = null;
let voiceCreation: Promise<string> | null = null;

async function getDipaVoice(apiKey: string): Promise<string> {
  if (cachedVoiceId) return cachedVoiceId;
  if (voiceCreation) return await voiceCreation;

  voiceCreation = (async () => {
    const listResponse = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/voices",
      { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(15_000) },
    );

    if (listResponse.ok) {
      const listed = await listResponse.json();
      const existing = Array.isArray(listed.voices)
        ? listed.voices.find((voice: any) => voice?.display_name === VOICE_DISPLAY_NAME && typeof voice.id === "string")
        : null;
      if (existing?.id) {
        cachedVoiceId = existing.id;
        return existing.id;
      }
    } else {
      const detail = await listResponse.text();
      console.error("[dipa-speech] Could not list stored voices:", listResponse.status, detail.slice(0, 240));
      throw new Error("Dipa could not load her saved voice profile.");
    }

    const createResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/voices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        store: true,
        voice: {
          model: TTS_MODEL,
          type: "prompted",
          display_name: VOICE_DISPLAY_NAME,
          language_code: "en-GH",
          region_code: "GH",
          accent: "Ghanaian English",
          persona: "Warm, professional conversational assistant",
          context: "Interactive conversation",
          description: "Warm, clear, confident, measured professional English with a natural Ghanaian West African sound.",
          prompted: { input: VOICE_DESCRIPTION },
        },
      }),
      signal: AbortSignal.timeout(55_000),
    });

    if (!createResponse.ok) {
      const detail = await createResponse.text();
      let providerMessage = "";
      try {
        providerMessage = String(JSON.parse(detail)?.error?.message || "");
      } catch {
        providerMessage = detail.slice(0, 240);
      }
      console.error("[dipa-speech] West African voice creation failed:", JSON.stringify({
        httpStatus: createResponse.status,
        providerMessage: providerMessage.slice(0, 240),
      }));
      throw new Error("Dipa's West African voice could not be prepared. Please try again shortly.");
    }

    const created = await createResponse.json();
    if (typeof created.id !== "string" || !created.id.startsWith("voice_")) {
      console.error("[dipa-speech] Voice creation returned no persistent voice ID.");
      throw new Error("Dipa's voice profile could not be saved.");
    }

    cachedVoiceId = created.id;
    console.info("[dipa-speech] Created persistent West African English voice profile.");
    return created.id;
  })();

  try {
    return await voiceCreation;
  } finally {
    voiceCreation = null;
  }
}

const VOICE_STYLE =
  "Speak naturally, clearly, warmly and professionally. Use a calm, conversational delivery at a measured pace.";
Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") {
    return respond({ ok: false, error: "This request could not be completed." }, 405);
  }

  const forwarded = request.headers.get("x-forwarded-for") || "";
  const ip = forwarded.split(",")[0].trim() || request.headers.get("cf-connecting-ip") || "anonymous";
  if (!allowRequest(ip)) {
    return respond({ ok: false, error: "Dipa's voice service has reached its short-term usage limit. Please try again shortly." }, 429);
  }

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 20_000) {
      return respond({ ok: false, error: "This response is too long to play as audio." }, 413);
    }
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return respond({ ok: false, error: "The text for audio playback could not be read." }, 400);
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return respond({ ok: false, error: "There is no response text to play." }, 400);
  if (text.length > 9_000) {
    return respond({ ok: false, error: "This response is too long to play as audio." }, 413);
  }

  // Use the existing Dipa Gemini credential. No additional API secret is required.
  const apiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!apiKey) {
    console.error("[dipa-speech] GEMINI_API_KEY is not configured.");
    return respond({ ok: false, error: "Dipa's voice service is not configured. Please contact Amineva support." }, 503);
  }

  try {
    const voiceId = await getDipaVoice(apiKey);
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        model: TTS_MODEL,
        input: [{
          type: "user_input",
          content: [{
            type: "text",
            text,
            annotations: [{
              type: "speech_metadata",
              style: VOICE_STYLE,
            }],
          }],
        }],
        response_format: { type: "audio", mime_type: "audio/wav" },
        generation_config: {
          speech_config: [{ voice: voiceId }],
        },
      }),
      signal: AbortSignal.timeout(55_000),
    });

    if (!response.ok) {
      const detail = await response.text();
      let providerMessage = "";
      try {
        providerMessage = String(JSON.parse(detail)?.error?.message || "");
      } catch {
        providerMessage = detail.slice(0, 200);
      }
      console.error("[dipa-speech] Gemini TTS request rejected:", JSON.stringify({
        httpStatus: response.status,
        providerMessage: providerMessage.slice(0, 240),
      }));

      if (response.status === 429) {
        return respond({ ok: false, error: "Dipa's voice service is temporarily rate-limited. Please try again shortly." }, 429);
      }
      if (response.status === 401 || response.status === 403) {
        return respond({ ok: false, error: "Dipa's voice service could not access its speech model. Please contact Amineva support." }, 502);
      }
      if (response.status === 404) {
        return respond({ ok: false, error: "Dipa's speech model is not available to the connected Google project." }, 502);
      }
      return respond({ ok: false, error: "Dipa could not generate audio for that response. Please try again." }, 502);
    }

    const result = await response.json();
    const audioBlock = Array.isArray(result.steps)
      ? result.steps
        .flatMap((step: any) => Array.isArray(step?.content) ? step.content : [])
        .reverse()
        .find((part: any) => part?.type === "audio" && typeof part.data === "string")
      : null;
    const audioBase64 = audioBlock?.data
      || result.output_audio?.data
      || result.audio?.data;

    if (typeof audioBase64 !== "string" || !audioBase64.length) {
      console.error("[dipa-speech] Gemini TTS returned no audio payload.");
      return respond({ ok: false, error: "Dipa's voice service returned an empty audio response. Please try again." }, 502);
    }

    return respond({
      ok: true,
      audio: audioBase64,
      mimeType: audioBlock?.mime_type || audioBlock?.mimeType || "audio/wav",
    });
  } catch (error) {
    console.error("[dipa-speech] Speech generation failed:", error);
    return respond({ ok: false, error: "Dipa is having difficulty generating audio right now. Please try again shortly." }, 502);
  }
});
