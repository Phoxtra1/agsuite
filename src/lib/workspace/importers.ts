import * as XLSX from "xlsx";
import { toMarkdown as legacyDocToMarkdown } from "@mdgate/doc";
import { toMarkdown as pdfToMarkdown } from "@mdgate/pdf";
import { inflateSync, strFromU8, unzipSync } from "fflate";
import { createDocument, updateDocument } from "@/lib/workspace/documents";
import { createSheet, updateSheet, cellId, type SheetPage } from "@/lib/workspace/sheets/documents";
import { createDeck, updateDeck, makeSlide, DEFAULT_THEME, type Slide } from "@/lib/workspace/slides/documents";
import { createForm, updateForm, type Question } from "@/lib/workspace/forms/documents";

export type ImportKind = "docs" | "sheets" | "slides" | "forms";

export const IMPORT_ACCEPT: Record<ImportKind, string> = {
  docs: ".txt,.md,.markdown,.html,.htm,.csv,.json,.pdf,.doc,.docx,.odt,.rtf",
  sheets: ".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods,.json",
  slides: ".txt,.md,.markdown,.json,.pptx,.pdf",
  forms: ".csv,.tsv,.txt,.json,.xlsx,.xls,.xlsm,.ods",
};

const baseName = (f: File) => f.name.replace(/\.[^.]+$/, "") || "Imported";
const ext = (f: File) => (f.name.split(".").pop() || "").toLowerCase();

function htmlToText(html: string): string {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,noscript").forEach((el) => el.remove());
  d.querySelectorAll("p,div,br,h1,h2,h3,h4,h5,h6,li,tr").forEach((el) => el.append("\n"));
  return (d.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Plain text → TipTap document (Markdown headings are retained as headings). */
export function textToDocJson(text: string) {
  const content = text.split(/\r?\n/).map((line) => {
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) return { type: "heading", attrs: { level: h[1].length }, content: h[2] ? [{ type: "text", text: h[2] }] : undefined };
    return line.trim() ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" };
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** Rows → sheet cells keyed "A1". */
export function rowsToSheetPage(name: string, rows: unknown[][]): SheetPage {
  const cells: SheetPage["cells"] = {};
  rows.forEach((row, r) =>
    row.forEach((v, c) => {
      if (v === null || v === undefined || v === "") return;
      cells[cellId(r, c)] = typeof v === "number" || typeof v === "boolean" ? v : String(v);
    }),
  );
  return { name, cells };
}

/** Text → slide blocks. Markdown headings, separators, or blank-line sections define slides. */
export function textToSlideBlocks(text: string): { title: string; body: string }[] {
  const chunks = /^#{1,2}\s/m.test(text)
    ? text.split(/^(?=#{1,2}\s)/m)
    : text.split(/\n\s*(?:---+)?\s*\n/);
  return chunks
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [first, ...rest] = c.split(/\r?\n/);
      return { title: first.replace(/^#{1,2}\s*/, "").trim(), body: rest.join("\n").trim() };
    });
}

/** CSV/text lines → questions. "Question, opt1|opt2|opt3" makes multiple choice; a trailing "*" marks required. */
export function linesToQuestions(text: string): Question[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const [rawTitle, rawOpts] = line.split(/,(.+)/).map((s) => s?.trim().replace(/^"|"$/g, ""));
      const required = rawTitle.endsWith("*");
      const title = rawTitle.replace(/\*$/, "").trim();
      const options = rawOpts ? rawOpts.split("|").map((o) => o.trim()).filter(Boolean) : [];
      return {
        id: `q${Date.now().toString(36)}${i}`,
        type: options.length ? "multiple_choice" : "short_answer",
        title,
        options: options.length ? options : undefined,
        required,
      } as Question;
    });
}

function parseXml(xml: string): Document {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.getElementsByTagName("parsererror").length) throw new Error("The Office document contains invalid XML.");
  return parsed;
}

function xmlParagraphs(xml: string, paragraphName: string, textName: string): string[] {
  const parsed = parseXml(xml);
  return Array.from(parsed.getElementsByTagName("*"))
    .filter((node) => node.localName === paragraphName)
    .map((paragraph) =>
      Array.from(paragraph.getElementsByTagName("*"))
        .filter((node) => node.localName === textName)
        .map((node) => node.textContent || "")
        .join(""),
    )
    .map((line) => line.trim())
    .filter(Boolean);
}

export function extractWordDocumentTextFromXml(xml: string): string {
  return xmlParagraphs(xml, "p", "t").join("\n");
}

export function extractOpenDocumentTextFromXml(xml: string): string {
  const parsed = parseXml(xml);
  return Array.from(parsed.getElementsByTagName("*"))
    .filter((node) => node.localName === "p" || node.localName === "h")
    .map((node) => (node.textContent || "").trim())
    .filter(Boolean)
    .join("\n");
}

export function extractPowerPointSlideFromXml(xml: string): { title: string; body: string } {
  const paragraphs = xmlParagraphs(xml, "p", "t");
  return { title: paragraphs[0] || "Untitled slide", body: paragraphs.slice(1).join("\n") };
}

async function readZipEntries(file: File): Promise<Record<string, Uint8Array>> {
  try {
    return unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error(`Could not open ${file.name}. Confirm it is a valid Office Open XML or OpenDocument file.`);
  }
}

async function importDocxText(file: File): Promise<string> {
  const archive = await readZipEntries(file);
  const documentXml = archive["word/document.xml"];
  if (!documentXml) throw new Error("This DOCX file does not contain a readable Word document.");
  return extractWordDocumentTextFromXml(strFromU8(documentXml));
}

async function importOdtText(file: File): Promise<string> {
  const archive = await readZipEntries(file);
  const contentXml = archive["content.xml"];
  if (!contentXml) throw new Error("This ODT file does not contain readable document content.");
  return extractOpenDocumentTextFromXml(strFromU8(contentXml));
}

async function importPdfText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return (await pdfToMarkdown(bytes, { path: file.name })).trim();
}

async function importLegacyWordText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return (await legacyDocToMarkdown(bytes, { path: file.name })).trim();
}

function decodeRtfHex(byteHex: string): string {
  const byte = parseInt(byteHex, 16);
  return new TextDecoder("windows-1252").decode(new Uint8Array([byte]));
}

export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\\'([0-9a-f]{2})/gi, (_match, hex: string) => decodeRtfHex(hex))
    .replace(/\\u(-?\d+)\??/g, (_match, code: string) => String.fromCharCode((Number(code) + 65536) % 65536))
    .replace(/\\par[d]?\b|\\line\b/g, "\n")
    .replace(/\\tab\b/g, "\t")
    .replace(/\\[a-zA-Z]+-?\d* ?/g, "")
    .replace(/\\([\\{}])/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/[\r\n]+/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

function binaryString(bytes: Uint8Array): string {
  let output = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    output += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return output;
}

function bytesFromBinaryString(value: string): Uint8Array {
  const output = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) output[i] = value.charCodeAt(i) & 0xff;
  return output;
}

function decodePdfUtf16Hex(hex: string): string {
  const bytes = bytesFromBinaryString(hex.replace(/\s+/g, "").match(/.{1,2}/g)?.map((part) => String.fromCharCode(parseInt(part, 16))).join("") || "");
  let result = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) result += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  return result;
}

function buildPdfCMap(streams: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const stream of streams) {
    for (const block of stream.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const pair of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
        map.set(pair[1].toUpperCase(), decodePdfUtf16Hex(pair[2]));
      }
    }
    for (const block of stream.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const range of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(<([0-9a-f]+)>|\[([\s\S]*?)\])/gi)) {
        const startHex = range[1].toUpperCase();
        const endHex = range[2].toUpperCase();
        const width = startHex.length;
        const start = BigInt(`0x${startHex}`);
        const end = BigInt(`0x${endHex}`);
        const count = Number(end - start + 1n);
        if (!Number.isFinite(count) || count < 1 || count > 4096) continue;
        if (range[4]) {
          const destination = BigInt(`0x${range[4]}`);
          for (let i = 0; i < count; i++) {
            const source = (start + BigInt(i)).toString(16).padStart(width, "0").toUpperCase();
            const target = (destination + BigInt(i)).toString(16).padStart(range[4].length, "0");
            map.set(source, decodePdfUtf16Hex(target));
          }
        } else if (range[5]) {
          const destinations = Array.from(range[5].matchAll(/<([0-9a-f]+)>/gi)).map((item) => item[1]);
          for (let i = 0; i < Math.min(count, destinations.length); i++) {
            const source = (start + BigInt(i)).toString(16).padStart(width, "0").toUpperCase();
            map.set(source, decodePdfUtf16Hex(destinations[i]));
          }
        }
      }
    }
  }
  return map;
}

function decodePdfBytes(bytes: Uint8Array, cmap: Map<string, string>): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodePdfUtf16Hex(Array.from(bytes.slice(2), (b) => b.toString(16).padStart(2, "0")).join(""));
  }
  if (cmap.size) {
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const widths = Array.from(new Set(Array.from(cmap.keys(), (key) => key.length))).sort((a, b) => b - a);
    let output = "";
    for (let offset = 0; offset < hex.length;) {
      const width = widths.find((size) => cmap.has(hex.slice(offset, offset + size)));
      if (width) {
        output += cmap.get(hex.slice(offset, offset + width)) || "";
        offset += width;
      } else {
        const byte = parseInt(hex.slice(offset, offset + 2), 16);
        output += new TextDecoder("windows-1252").decode(new Uint8Array([byte]));
        offset += 2;
      }
    }
    return output;
  }
  return new TextDecoder("windows-1252").decode(bytes);
}

function decodePdfToken(token: string, cmap: Map<string, string>): string {
  if (token.startsWith("<")) {
    const hex = token.slice(1, -1).replace(/\s+/g, "");
    const bytes = new Uint8Array((hex.match(/.{1,2}/g) || []).map((part) => parseInt(part, 16)));
    return decodePdfBytes(bytes, cmap);
  }
  const literal = token.slice(1, -1)
    .replace(/\\([nrtbf()\\])/g, (_match, key: string) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" }[key] || key))
    .replace(/\\([0-7]{1,3})/g, (_match, octal: string) => String.fromCharCode(parseInt(octal, 8)))
    .replace(/\\\r?\n/g, "");
  return decodePdfBytes(bytesFromBinaryString(literal), cmap);
}

function extractPdfTextFromStream(stream: string, cmap: Map<string, string>): string {
  const output: string[] = [];
  const showText = /\[((?:\\.|[^\]])*)\]\s*TJ|((?:\((?:\\.|[^\\)])*\)|<[0-9a-f\s]+>)\s*(?:Tj|'))/gis;
  for (const command of stream.matchAll(showText)) {
    if (command[1] !== undefined) {
      const tokens = command[1].match(/\((?:\\.|[^\\)])*\)|<[0-9a-f\s]+>/gi) || [];
      output.push(tokens.map((token) => decodePdfToken(token, cmap)).join(""));
    } else if (command[2]) {
      const token = command[2].replace(/\s*(?:Tj|')\s*$/i, "");
      output.push(decodePdfToken(token, cmap));
    }
  }
  return output.join(" ").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[ \t]+/g, " ").trim();
}

/** Extract selectable text from a PDF. Image-only/scanned PDFs need OCR and are reported as unsupported. */
export function extractPdfPages(bytes: Uint8Array): string[] {
  const source = binaryString(bytes);
  const objects = new Map<number, { body: string; stream?: string }>();
  const orderedIds: number[] = [];
  for (const match of source.matchAll(/(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g)) {
    const id = Number(match[1]);
    const body = match[2];
    const streamMatch = body.match(/\bstream\r?\n([\s\S]*?)\r?\nendstream\b/);
    let decodedStream: string | undefined;
    if (streamMatch) {
      const dictionary = body.slice(0, body.indexOf("stream"));
      const rawStream = streamMatch[1];
      if (/\/FlateDecode\b/.test(dictionary)) {
        try { decodedStream = binaryString(inflateSync(bytesFromBinaryString(rawStream))); } catch { decodedStream = ""; }
      } else {
        decodedStream = rawStream;
      }
    }
    objects.set(id, { body, stream: decodedStream });
    orderedIds.push(id);
  }

  const objectEntries = Array.from(objects.entries());
  const streamValues = objectEntries.map(([, value]) => value.stream).filter((value): value is string => !!value);
  const cmap = buildPdfCMap(streamValues);
  const byId = objects;
  const pageIds: number[] = [];

  const catalog = objectEntries.find(([, value]) => /\/Type\s*\/Catalog\b/.test(value.body));
  const rootPages = catalog?.[1].body.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
  const walkPages = (id: number, depth = 0) => {
    if (depth > 20) return;
    const object = byId.get(id);
    if (!object) return;
    if (/\/Type\s*\/Page\b/.test(object.body)) {
      pageIds.push(id);
      return;
    }
    const kids = object.body.match(/\/Kids\s*\[([\s\S]*?)\]/);
    if (kids) {
      for (const ref of kids[1].matchAll(/(\d+)\s+\d+\s+R/g)) walkPages(Number(ref[1]), depth + 1);
    }
  };
  if (rootPages) walkPages(Number(rootPages[1]));
  if (!pageIds.length) {
    for (const [id, value] of objectEntries) if (/\/Type\s*\/Page\b/.test(value.body)) pageIds.push(id);
  }

  const pages = pageIds.map((id) => {
    const body = byId.get(id)?.body || "";
    const contents = body.match(/\/Contents\s*(?:\[([\s\S]*?)\]|(\d+\s+\d+\s+R))/);
    const refs = contents ? Array.from((contents[1] || contents[2] || "").matchAll(/(\d+)\s+\d+\s+R/g)).map((ref) => Number(ref[1])) : [];
    return refs.map((ref) => extractPdfTextFromStream(byId.get(ref)?.stream || "", cmap)).filter(Boolean).join("\n");
  });
  const result = pages.filter((page) => page.trim());
  if (result.length) return result;

  const fallback = orderedIds.map((id) => byId.get(id)?.stream || "")
    .filter((stream) => stream && !/beginbfchar|beginbfrange/.test(stream))
    .map((stream) => extractPdfTextFromStream(stream, cmap))
    .filter(Boolean);
  if (fallback.length) return fallback;
  throw new Error("No selectable text was found in this PDF. Scanned/image-only PDFs cannot be converted without OCR.");
}

async function readSpreadsheetWorkbook(file: File, extension: string): Promise<XLSX.WorkBook> {
  if (["csv", "tsv", "txt"].includes(extension)) {
    const text = await file.text();
    const firstLine = text.split(/\r?\n/, 1)[0] || "";
    const counts = [",", "\t", ";", "|"].map((delimiter) => ({
      delimiter,
      count: firstLine.split(delimiter).length - 1,
    }));
    const delimiter = extension === "tsv" ? "\t" : counts.sort((a, b) => b.count - a.count)[0].delimiter;
    return XLSX.read(text, { type: "string", FS: delimiter });
  }
  return XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
}

function workbookRows(workbook: XLSX.WorkBook): unknown[][][] {
  return workbook.SheetNames.map((name) =>
    XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: true, defval: null }),
  );
}

export function rowsToQuestions(rows: unknown[][]): Question[] {
  const nonEmpty = rows.filter((row) => row.some((value) => value !== null && value !== undefined && String(value).trim() !== ""));
  if (!nonEmpty.length) return [];
  const firstRow = nonEmpty[0].map((value) => String(value ?? "").trim().toLowerCase());
  const hasHeader = firstRow.some((value) => ["question", "prompt", "title", "required", "options", "type"].includes(value));
  const dataRows = hasHeader ? nonEmpty.slice(1) : nonEmpty;
  return dataRows.map((row, index) => {
    const title = String(row[0] ?? "").trim().replace(/\*$/, "");
    if (!title) return null;
    const optionText = String(row[1] ?? "").trim();
    const options = optionText.split(/[|;]/).map((value) => value.trim()).filter(Boolean);
    const requiredValue = String(row[2] ?? "").trim().toLowerCase();
    return {
      id: `q${Date.now().toString(36)}${index}`,
      type: options.length ? "multiple_choice" : "short_answer",
      title,
      options: options.length ? options : undefined,
      required: /^(true|yes|y|1|required)$/.test(requiredValue) || String(row[0] ?? "").trim().endsWith("*"),
    } as Question;
  }).filter((question): question is Question => !!question);
}

function sheetPagesFromJson(data: any): SheetPage[] {
  const workbook = data?.workbook_json || data?.workbook || data;
  if (Array.isArray(workbook?.sheets)) {
    return workbook.sheets.map((sheet: any, index: number) => {
      if (sheet?.cells && typeof sheet.cells === "object") {
        return { ...sheet, name: sheet.name || `Sheet${index + 1}`, cells: sheet.cells };
      }
      const rows = Array.isArray(sheet?.rows) ? sheet.rows : Array.isArray(sheet?.data) ? sheet.data : [];
      return rowsToSheetPage(sheet?.name || `Sheet${index + 1}`, rows);
    });
  }
  if (Array.isArray(data) && data.every((row) => Array.isArray(row))) return [rowsToSheetPage("Sheet1", data)];
  const records: any[] = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [data];
  if (!records.length || !records.some((record) => record && typeof record === "object")) return [];
  const headers = Array.from(new Set(records.flatMap((record) => Object.keys(record ?? {}))));
  return [rowsToSheetPage("Sheet1", [headers, ...records.map((record) => headers.map((header) => record?.[header]))])];
}

/** Imports a file into a brand-new item of the selected productivity tool. */
export async function importFile(kind: ImportKind, file: File): Promise<string> {
  const title = baseName(file);
  const extension = ext(file);
  const allowed = IMPORT_ACCEPT[kind].split(",").map((value) => value.trim().replace(/^\./, ""));
  if (!allowed.includes(extension)) {
    throw new Error(`The .${extension || "unknown"} format is not supported in ${kind}. Choose one of the listed formats.`);
  }

  if (kind === "sheets") {
    let pages: SheetPage[];
    if (extension === "json") {
      pages = sheetPagesFromJson(JSON.parse(await file.text()));
    } else {
      const workbook = await readSpreadsheetWorkbook(file, extension);
      pages = workbook.SheetNames.map((name, index) =>
        rowsToSheetPage(name || `Sheet${index + 1}`, XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: true, defval: null })),
      );
    }
    if (!pages.length || !pages.some((page) => Object.keys(page.cells).length)) throw new Error("No spreadsheet data was found in this file.");
    const sheet = await createSheet(title);
    const contentText = pages.map((page) => Object.values(page.cells).join(" ")).join(" ").slice(0, 5000);
    await updateSheet(sheet.id, { workbook_json: { sheets: pages, activeSheet: 0 }, content_text: contentText });
    return sheet.id;
  }

  if (kind === "docs") {
    let text = "";
    if (extension === "pdf") {
      text = await importPdfText(file);
    } else if (extension === "doc") {
      text = await importLegacyWordText(file);
    } else if (extension === "docx") {
      text = await importDocxText(file);
    } else if (extension === "odt") {
      text = await importOdtText(file);
    } else if (extension === "rtf") {
      text = rtfToText(await file.text());
    } else {
      const raw = await file.text();
      if (extension === "html" || extension === "htm") text = htmlToText(raw);
      else if (extension === "json") {
        const json = JSON.parse(raw);
        if (json?.type === "doc") {
          const document = await createDocument(title);
          await updateDocument(document.id, { content_json: json, content_text: "" });
          return document.id;
        }
        text = JSON.stringify(json, null, 2);
      } else text = raw;
    }
    if (!text.trim()) throw new Error(extension === "pdf" ? "No selectable text was found in this PDF. Scanned/image-only PDFs require OCR; upload the original PDF to Drive to keep it unchanged." : "No readable text was found in this file.");
    const document = await createDocument(title);
    await updateDocument(document.id, { content_json: textToDocJson(text), content_text: text });
    return document.id;
  }

  if (kind === "slides") {
    let blocks: { title: string; body: string }[];
    if (extension === "pptx") {
      const archive = await readZipEntries(file);
      const slidePaths = Object.keys(archive)
        .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
        .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1] || 0) - Number(b.match(/slide(\d+)/)?.[1] || 0));
      blocks = slidePaths.map((path) => extractPowerPointSlideFromXml(strFromU8(archive[path])));
    } else if (extension === "pdf") {
      blocks = textToSlideBlocks(await importPdfText(file));
    } else if (extension === "json") {
      const json = JSON.parse(await file.text());
      if (Array.isArray(json?.slides) && json.slides[0]?.elements) {
        const deck = await createDeck(title);
        await updateDeck(deck.id, { deck_json: { theme: DEFAULT_THEME, ...json } });
        return deck.id;
      }
      const slides = Array.isArray(json?.slides) ? json.slides : Array.isArray(json) ? json : [];
      blocks = slides.map((slide: any) => ({
        title: String(slide.title ?? slide.name ?? ""),
        body: String(slide.body ?? slide.content ?? slide.text ?? ""),
      }));
    } else {
      blocks = textToSlideBlocks(await file.text());
    }
    if (!blocks.length) throw new Error("No slide content was found in this file.");
    const slides: Slide[] = blocks.map((block, index) => {
      const slide = makeSlide(index === 0 && !block.body ? "title" : "titleContent", DEFAULT_THEME);
      if (slide.elements[0]) slide.elements[0].text = block.title;
      if (slide.elements[1]) slide.elements[1].text = block.body;
      return slide;
    });
    const deck = await createDeck(title);
    await updateDeck(deck.id, {
      deck_json: { slides, theme: DEFAULT_THEME, activeSlide: 0 },
      content_text: blocks.map((block) => `${block.title}\n${block.body}`).join("\n").slice(0, 5000),
    });
    return deck.id;
  }

  // Forms accept a question-per-row text file or a spreadsheet with Question, Options and Required columns.
  let questions: Question[];
  if (extension === "json") {
    const json = JSON.parse(await file.text());
    const source: any[] = Array.isArray(json) ? json : json?.questions ?? [];
    questions = source.map((question, index) => ({
      id: question.id ?? `q${Date.now().toString(36)}${index}`,
      type: question.type ?? (question.options?.length ? "multiple_choice" : "short_answer"),
      title: String(question.title ?? question.question ?? ""),
      options: question.options,
      required: !!question.required,
    })).filter((question) => question.title.trim()) as Question[];
  } else if (["xlsx", "xls", "xlsm", "ods", "csv", "tsv"].includes(extension)) {
    const workbook = await readSpreadsheetWorkbook(file, extension);
    const firstSheet = workbook.SheetNames[0];
    questions = firstSheet ? rowsToQuestions(XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheet], { header: 1, raw: true, defval: null })) : [];
  } else {
    questions = linesToQuestions(await file.text());
  }
  if (!questions.length) throw new Error("No questions were found. Use one question per row or provide a Question, Options and Required spreadsheet.");
  const form = await createForm(title);
  await updateForm(form.id, { questions });
  return form.id;
}
