import { cleanModelJson, isExactISODate, isHttpUrl, publisherFromUrl } from "./historicalEvents.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-amineva-client",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function getGeminiApiKey(): { key: string; variable: string } {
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
  for (const variable of preferredNames) {
    const key = Deno.env.get(variable)?.trim();
    if (key) return { key, variable };
  }
  const candidates = Object.keys(Deno.env.toObject())
    .filter((name) => /(?:GEMINI|GOOGLE)/i.test(name) && /(?:API|GENAI|AI_STUDIO)/i.test(name) && /(?:KEY|TOKEN)/i.test(name))
    .sort();
  for (const variable of candidates) {
    const key = Deno.env.get(variable)?.trim();
    if (key) return { key, variable };
  }
  console.error("[docs-intelligence] No Gemini key found. Matching environment variable names:", candidates);
  return { key: "", variable: "" };
}

const textActions: Record<string, string> = {
  summarize: "Summarise accurately, retaining important facts, names, dates, figures and conclusions. Do not add facts.",
  summarize_topic: "Provide an objective, structured, factual overview of the topic based on the supplied description and questions. Distinguish established facts from areas requiring primary-source verification. Do not invent citations or figures.",
  rewrite: "Rewrite for clarity, coherence and professional quality while preserving meaning, facts and intent.",
  grammar: "Correct grammar, spelling, punctuation and sentence construction without changing meaning.",
  tone: "Improve the writing using the requested tone while preserving meaning and factual details.",
  translate: "Translate into the requested target language. Preserve meaning, names, figures, formatting and technical terms.",
  expand: "Expand with useful explanation and logical detail. Do not invent facts, statistics, citations or commitments.",
  shorten: "Make the content more concise while retaining all material facts, obligations, decisions and meaning.",
  executive_summary: "Produce a decision-oriented executive summary covering purpose, key findings, material figures, decisions and implications where present.",
  action_items: "Extract only action items stated or clearly assigned. Include owner and deadline only when provided. Do not invent assignments.",
  decisions: "Extract decisions explicitly made. Include decision-maker and date only when stated. Do not turn suggestions into decisions.",
  risks: "Identify risks evidenced by the content. State risk, supporting reason and likely impact. Distinguish explicit from inferred risks.",
};

async function gemini(apiKey: string, model: string, prompt: string, options: { search?: boolean; json?: boolean; tokens?: number } = {}) {
  const generationConfig: Record<string, unknown> = {
    temperature: options.search ? 0.15 : 0.25,
    maxOutputTokens: options.tokens || 6144,
  };
  if (options.json) generationConfig.responseMimeType = "application/json";
  const payload: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig,
  };
  if (options.search) payload.tools = [{ google_search: {} }];
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(55000),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("[docs-intelligence] Gemini HTTP status:", response.status, detail.slice(0, 250));
    throw new Error("Dipa's AI service could not complete the request (provider HTTP " + response.status + ").");
  }
  const data = await response.json();
  const candidate = data.candidates && data.candidates[0];
  const output = (candidate?.content?.parts || []).map((part: { text?: string }) => part.text || "").join("").trim();
  if (!output) throw new Error("Dipa's AI service returned an empty response.");
  return { output, candidate };
}

async function historical(apiKey: string, body: Record<string, unknown>) {
  const date = String(body.date || "").trim();
  if (!isExactISODate(date)) return respond({ error: "A valid exact date including year is required." }, 400);
  const region = String(body.region || "Africa first").slice(0, 40);
  const category = String(body.category || "all").slice(0, 80);
  const dateLabel = new Date(date + "T00:00:00Z").toLocaleDateString("en", {
    weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  });
  const regionInstruction = region === "Africa first"
    ? "Prioritise African events, then major international events."
    : region === "Africa" ? "Return African events only."
    : region === "International" ? "Return major international events outside Africa."
    : "Cover Africa and all world regions.";
  const prompt = [
    "Research prominent historical events that OCCURRED on exact date " + dateLabel + " (" + date + "). The year is mandatory. Exclude events from other years.",
    regionInstruction,
    "Category: " + category + ". Prefer consequential, well-documented events. Search credible African and international records.",
    "For each event give occurrence date, title, location, region, category, factual summary, significance, key people, evidence for exact date and caveats.",
    "Use Google Search grounding. sourceIndexes must refer only to groundingChunks. Never invent URLs or treat publication dates as occurrence dates.",
    "Return JSON only: {events:[{occurrenceDate:'YYYY-MM-DD',title:string,location:string,region:'Africa'|'International',category:string,summary:string,significance:string,people:string[],prominence:'major'|'notable',dateBasis:string,sourceIndexes:number[],confidence:'corroborated'|'single-source'|'contested',caveat:string}]}. Omit events without verified exact occurrence dates.",
  ].join("\n\n");
  const result = await gemini(apiKey, "gemini-3.8-flash", prompt, { search: true, json: true, tokens: 8192 });
  let parsed: { events?: Array<Record<string, unknown>> };
  try { parsed = JSON.parse(cleanModelJson(result.output)); }
  catch { throw new Error("Historical research returned invalid structured data."); }
  const chunks = Array.isArray(result.candidate?.groundingMetadata?.groundingChunks)
    ? result.candidate.groundingMetadata.groundingChunks : [];
  const events = (Array.isArray(parsed.events) ? parsed.events : []).slice(0, 12).map((item) => {
    const indexes = Array.isArray(item.sourceIndexes)
      ? [...new Set(item.sourceIndexes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < chunks.length))]
      : [];
    const sources = indexes.map((n) => {
      const web = chunks[n]?.web;
      if (!web?.uri || !isHttpUrl(web.uri)) return null;
      const publisher = publisherFromUrl(web.uri);
      return { name: String(web.title || publisher || "Historical source"), publisher, url: web.uri, sourceType: "Google Search result" };
    }).filter((source): source is NonNullable<typeof source> => source !== null).slice(0, 6);
    if (String(item.occurrenceDate || "") !== date || !String(item.title || "").trim() ||
      !String(item.summary || "").trim() || !sources.length) return null;
    const publishers = new Set(sources.map((source) => source.publisher).filter(Boolean));
    return {
      occurrenceDate: date,
      title: String(item.title).slice(0, 240),
      location: String(item.location || "Location not established").slice(0, 180),
      region: item.region === "Africa" ? "Africa" : "International",
      category: String(item.category || "Historical event").slice(0, 80),
      summary: String(item.summary).slice(0, 1800),
      significance: String(item.significance || "").slice(0, 900),
      people: Array.isArray(item.people) ? item.people.slice(0, 12).map((v) => String(v).slice(0, 100)) : [],
      prominence: item.prominence === "major" ? "major" : "notable",
      dateBasis: String(item.dateBasis || "").slice(0, 500),
      confidence: item.confidence === "contested" ? "contested" : publishers.size >= 2 ? "corroborated" : "single-source",
      caveat: String(item.caveat || "").slice(0, 600),
      sources,
    };
  }).filter((event): event is NonNullable<typeof event> => event !== null);
  events.sort((a, b) => a.region === b.region
    ? (a.prominence === b.prominence ? a.title.localeCompare(b.title) : a.prominence === "major" ? -1 : 1)
    : a.region === "Africa" ? -1 : 1);
  return respond({ events, date, count: events.length });
}

function legalPrompt(text: string) {
  return [
    "You are Dipa Legal, a document-analysis assistant. This is preliminary information, not legal advice.",
    "Analyze only the supplied document. Never invent statutes, cases, citations, courts, years, legal authorities or precedent status. Do not claim to have checked current law or external sources. If jurisdiction is unclear, state this in requiredInformation. Do not include an authority unless you can identify it with high confidence; otherwise return an empty authorities array.",
    "Return one JSON object with fields: documentContext, primaryDomain, recommendedPractitioner, legalIssues, requiredInformation, authorities, strengths, weaknesses, opposingArguments, preliminaryAssessment, disclaimer, analyzedAt.",
    "legalIssues must be an array of objects with id, category (Clause Ambiguity, Missing Clause, Risk Exposure, Inconsistency, Regulatory Gap), severity (High, Medium, Low), title, description, impactOnAuthor.",
    "authorities must be an array of objects with citation, court, jurisdiction, year, principle, relevance, precedentialStatus (Binding Precedent, Persuasive Authority, Statutory Regulation, No Verified Authority Found).",
    "All other list fields must be arrays of strings. Include a clear disclaimer that a qualified lawyer in the relevant jurisdiction must verify all legal issues and authorities.",
    "DOCUMENT START", text, "DOCUMENT END",
  ].join("\n\n");
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 100000) return respond({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid object");
  } catch {
    return respond({ error: "Request body must be a valid JSON object." }, 400);
  }
  const action = String(body.action || "");
  const configuredKey = getGeminiApiKey();
  const apiKey = configuredKey.key;
  if (!apiKey) return respond({ error: "Dipa is not configured. Add the Gemini API key to Supabase Edge Function secrets using GEMINI_API_KEY (recommended), GOOGLE_GEMINI_API_KEY, GOOGLE_API_KEY or GOOGLE_GENAI_API_KEY." }, 503);
  console.info("[docs-intelligence] Gemini key resolved from environment variable:", configuredKey.variable);
  if (action === "health") {
    try {
      await gemini(apiKey, "gemini-3.5-flash-lite", "Reply with exactly: OK.", { tokens: 32 });
      return respond({ ok: true, gemini: "connected", model: "gemini-3.5-flash-lite" });
    } catch (error) {
      console.error("[docs-intelligence] health check failed:", error);
      return respond({ ok: false, gemini: "unavailable", error: error instanceof Error ? error.message : "Gemini connection failed." }, 502);
    }
  }
  try {
    if (action === "historical_events_search") return await historical(apiKey, body);
    const text = String(body.text || "").trim();
    if (!text) return respond({ error: "Text is required for this Dipa operation." }, 400);
    if (text.length > 80000) return respond({ error: "Text is too long. Select a shorter passage or document." }, 413);
    if (textActions[action]) {
      const tone = String(body.tone || "professional, clear and natural").slice(0, 100);
      const language = String(body.targetLanguage || "English").slice(0, 80);
      const prompt = [
        "You are Dipa, the AI assistant embedded in Amineva Workspace.",
        "Perform this operation on the supplied " + (body.scope === "selection" ? "selected passage" : "document") + ": " + action + ".",
        textActions[action],
        "Requested tone: " + tone + ". Target language: " + language + ".",
        "Return the usable result only. Preserve the source meaning and do not fabricate facts, figures, citations or commitments.",
        "CONTENT START", text, "CONTENT END",
      ].join("\n\n");
      const result = await gemini(apiKey, "gemini-3.5-flash-lite", prompt, { tokens: 6144 });
      return respond({ result: result.output, text: result.output });
    }
    if (action === "dipa_legal_analysis") {
      const result = await gemini(apiKey, "gemini-3.8-flash", legalPrompt(text), { json: true, tokens: 8192 });
      let analysis: Record<string, unknown>;
      try { analysis = JSON.parse(cleanModelJson(result.output)); }
      catch { throw new Error("Dipa Legal returned invalid structured data."); }
      const listFields = ["legalIssues", "requiredInformation", "authorities", "strengths", "weaknesses", "opposingArguments"];
      for (const field of listFields) {
        if (!Array.isArray(analysis[field])) analysis[field] = [];
      }
      for (const field of ["documentContext", "primaryDomain", "recommendedPractitioner", "preliminaryAssessment"]) {
        if (typeof analysis[field] !== "string") analysis[field] = "";
      }
      analysis.analyzedAt = new Date().toISOString();
      analysis.disclaimer = String(analysis.disclaimer ||
        "This is preliminary document analysis, not legal advice. A qualified lawyer in the relevant jurisdiction must verify all findings and authorities.");
      return respond({ analysis });
    }
    return respond({ error: "Unsupported Dipa action." }, 400);
  } catch (error) {
    console.error("[docs-intelligence] request failed:", error);
    return respond({ error: error instanceof Error ? error.message : "Dipa could not complete this request." }, 502);
  }
});
