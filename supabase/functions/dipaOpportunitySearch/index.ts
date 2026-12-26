const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-amineva-client",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function geminiKey(): { key: string; variable: string } {
  const preferredNames = [
    "GEMINI_API_KEY",
    "GOOGLE_GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "GOOGLE_GENAI_API_KEY",
    "GEMINI_KEY",
    "GOOGLE_AI_API_KEY",
    "GOOGLE_AI_STUDIO_API_KEY",
    "GOOGLE_GENAI_KEY",
  ];
  for (const name of preferredNames) {
    const value = Deno.env.get(name)?.trim();
    if (value) return { key: value, variable: name };
  }
  const candidates = Object.keys(Deno.env.toObject())
    .filter((name) => /(?:GEMINI|GOOGLE)/i.test(name) && /(?:API|GENAI|AI_STUDIO)/i.test(name) && /(?:KEY|TOKEN)/i.test(name))
    .sort();
  for (const name of candidates) {
    const value = Deno.env.get(name)?.trim();
    if (value) return { key: value, variable: name };
  }
  console.error("[dipaOpportunitySearch] No Gemini key found. Matching environment variable names:", candidates);
  return { key: "", variable: "" };
}

function cleanJson(value: string): string {
  return value.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
}

function isHttpUrl(value: unknown): value is string {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return respond({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return respond({ error: "Request body must be a valid JSON object." }, 400);
  }

  const action = String(body.action || "dipaOpportunitySearch");
  if (action !== "dipaOpportunitySearch" && action !== "search") {
    return respond({ error: "Unsupported opportunity-intelligence action." }, 400);
  }

  const query = String(body.query || "").trim().slice(0, 400);
  const sector = String(body.sector || "All sectors").trim().slice(0, 160);
  const region = String(body.region || "Ghana").trim().slice(0, 160);
  if (query.length < 3) return respond({ error: "Enter a search query of at least three characters." }, 400);

  const configuredKey = geminiKey();
  const apiKey = configuredKey.key;
  if (!apiKey) {
    return respond({ error: "Dipa is not configured. Add the Gemini API key to Supabase Edge Function secrets using GEMINI_API_KEY (recommended), GOOGLE_GEMINI_API_KEY, GOOGLE_API_KEY or GOOGLE_GENAI_API_KEY." }, 503);
  }
  console.info("[dipaOpportunitySearch] Gemini key resolved from environment variable:", configuredKey.variable);

  const prompt = [
    "You are Dipa, Amineva's business opportunity and prospect intelligence assistant.",
    "Research current, verifiable opportunities and relevant organisations using Google Search grounding. Focus on the user's query, sector and geographic region.",
    "Search for genuine business prospects, public procurement or tender opportunities, investment programmes, funding calls, institutional partnerships, market-entry opportunities and material sector developments only where relevant to the query.",
    "Prioritise official organisation websites, government portals, procurement portals, development finance institutions, established companies and credible industry bodies. Do not invent organisations, contacts, tenders, amounts, deadlines, eligibility rules or URLs.",
    "For each result, distinguish a confirmed open opportunity from an organisation/prospect or general market signal. If current status or deadline cannot be verified, say so explicitly. Do not present an expired or historical item as open.",
    "Return JSON only in this shape: {summary:string, opportunities:[{name:string,type:string,location:string,sector:string,description:string,relevance:string,status:string,deadline:string,nextStep:string,sourceIndexes:number[]}]}.",
    "Use only sourceIndexes that correspond to Google Search groundingChunks. If no verifiable results are found, return an empty opportunities array and explain the evidence limitation in summary.",
    "Search query: " + query,
    "Sector: " + sector,
    "Geographic region: " + region,
  ].join("\n\n");

  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.15, maxOutputTokens: 8192 },
      }),
      signal: AbortSignal.timeout(55000),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error("[dipaOpportunitySearch] Gemini HTTP status:", response.status, detail.slice(0, 300));
      return respond({ error: "Dipa opportunity research failed at the AI provider (HTTP " + response.status + ")." }, 502);
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    const output = (candidate?.content?.parts || []).map((part: { text?: string }) => part.text || "").join("").trim();
    if (!output) return respond({ error: "Dipa returned an empty opportunity-research result." }, 502);

    let parsed: { summary?: unknown; opportunities?: Array<Record<string, unknown>> };
    try {
      parsed = JSON.parse(cleanJson(output));
    } catch {
      console.error("[dipaOpportunitySearch] Invalid JSON returned by Gemini.");
      return respond({ error: "Dipa returned an unreadable research result. Please try again." }, 502);
    }

    const chunks = Array.isArray(candidate?.groundingMetadata?.groundingChunks)
      ? candidate.groundingMetadata.groundingChunks : [];
    const sources = chunks.map((chunk: any) => {
      const uri = chunk?.web?.uri;
      if (!isHttpUrl(uri)) return null;
      return { title: String(chunk.web.title || new URL(uri).hostname).slice(0, 180), url: uri };
    }).filter((item: any): item is { title: string; url: string } => item !== null).slice(0, 20);

    const opportunities = (Array.isArray(parsed.opportunities) ? parsed.opportunities : []).slice(0, 12).map((item) => {
      const indexes = Array.isArray(item.sourceIndexes)
        ? [...new Set(item.sourceIndexes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < sources.length))]
        : [];
      return {
        name: String(item.name || "").trim().slice(0, 220),
        type: String(item.type || "Business prospect").slice(0, 80),
        location: String(item.location || region).slice(0, 160),
        sector: String(item.sector || sector).slice(0, 120),
        description: String(item.description || "").slice(0, 1200),
        relevance: String(item.relevance || "").slice(0, 800),
        status: String(item.status || "Status not verified").slice(0, 160),
        deadline: String(item.deadline || "Not verified").slice(0, 100),
        nextStep: String(item.nextStep || "Verify details with the original organisation.").slice(0, 500),
        sources: indexes.map((index) => sources[index]).filter(Boolean).slice(0, 5),
      };
    }).filter((item) => item.name && item.description && item.sources.length);

    return respond({
      ok: true,
      query,
      sector,
      region,
      summary: String(parsed.summary || "").slice(0, 1600),
      opportunities,
      prospects: opportunities,
      sources,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[dipaOpportunitySearch] request failed:", error);
    return respond({ error: error instanceof Error ? error.message : "Dipa opportunity research could not be completed." }, 502);
  }
});
