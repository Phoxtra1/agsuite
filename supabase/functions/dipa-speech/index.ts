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
const TTS_URL = `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`;
const SPEECH_STYLE =
  "Use natural, fluent Ghanaian English, representing a clear and authentic West African English accent. " +
  "Use Ghanaian English pronunciation, intonation, vowel quality and conversational cadence. " +
  "Sound warm, composed, intelligent and professional, with a measured, comfortable pace. " +
  "Keep the accent natural and respectful, never exaggerated or caricatured. " +
  "Do not use a British or American accent.";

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

  // Reuse Dipa's existing Gemini secret; no additional credential is required.
  const apiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!apiKey) {
    console.error("[dipa-speech] GEMINI_API_KEY is not configured.");
    return respond({ ok: false, error: "Dipa's voice service is not configured. Please contact Amineva support." }, 503);
  }

  try {
    const response = await fetch(TTS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [{
            text,
            speechMetadata: { style: SPEECH_STYLE },
          }],
        }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: "Kore" },
            },
            languageCode: "en",
          },
        },
      }),
      signal: AbortSignal.timeout(55_000),
    });

    if (!response.ok) {
      const detail = await response.text();
      let providerMessage = "";
      let providerStatus = "";
      try {
        const payload = JSON.parse(detail);
        providerMessage = String(payload?.error?.message || "");
        providerStatus = String(payload?.error?.status || "");
      } catch {
        providerMessage = detail.slice(0, 240);
      }
      console.error("[dipa-speech] Gemini TTS request rejected:", JSON.stringify({
        httpStatus: response.status,
        providerStatus,
        providerMessage: providerMessage.slice(0, 240),
      }));

      if (response.status === 429 || providerStatus === "RESOURCE_EXHAUSTED") {
        return respond({ ok: false, error: "Dipa's voice service is temporarily rate-limited. Please try again shortly." }, 429);
      }
      if (response.status === 401 || response.status === 403) {
        return respond({ ok: false, error: "Dipa's voice service could not access its speech model. Please contact Amineva support." }, 502);
      }
      if (response.status === 404) {
        return respond({ ok: false, error: "Dipa's configured speech model is not available to the connected Google project." }, 502);
      }
      return respond({ ok: false, error: "Dipa could not generate audio for that response. Please try again." }, 502);
    }

    const result = await response.json();
    const audioPart = result?.candidates?.[0]?.content?.parts?.find(
      (part: any) => typeof part?.inlineData?.data === "string" && String(part?.inlineData?.mimeType || "").startsWith("audio/"),
    );
    const audioBase64 = audioPart?.inlineData?.data;
    const mimeType = audioPart?.inlineData?.mimeType || "audio/wav";

    if (typeof audioBase64 !== "string" || !audioBase64.length) {
      console.error("[dipa-speech] Gemini TTS returned no audio data.");
      return respond({ ok: false, error: "Dipa's voice service returned an empty audio response. Please try again." }, 502);
    }

    return respond({ ok: true, audio: audioBase64, mimeType });
  } catch (error) {
    console.error("[dipa-speech] Speech generation failed:", error);
    return respond({ ok: false, error: "Dipa is having difficulty generating audio right now. Please try again shortly." }, 502);
  }
});
