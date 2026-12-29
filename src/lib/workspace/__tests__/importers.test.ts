import { describe, it, expect } from "vitest";
import {
  extractOpenDocumentTextFromXml,
  IMPORT_ACCEPT,
  extractPdfPages,
  extractPowerPointSlideFromXml,
  extractWordDocumentTextFromXml,
  linesToQuestions,
  rowsToQuestions,
  rowsToSheetPage,
  rtfToText,
  textToDocJson,
  textToSlideBlocks,
} from "../importers";

describe("workspace importers", () => {
  it("allows legacy Word DOC and PDF document imports", () => {
    expect(IMPORT_ACCEPT.docs).toContain(".doc");
    expect(IMPORT_ACCEPT.docs).toContain(".pdf");
  });

  it("maps rows to A1 cells", () => {
    const page = rowsToSheetPage("S", [["Name", "Age"], ["Ama", 30]]);
    expect(page.cells).toEqual({ A1: "Name", B1: "Age", A2: "Ama", B2: 30 });
  });

  it("splits markdown headings into slides", () => {
    expect(textToSlideBlocks("# One\nbody\n# Two")).toEqual([
      { title: "One", body: "body" },
      { title: "Two", body: "" },
    ]);
  });

  it("parses choice questions and required marker", () => {
    const [question] = linesToQuestions("Favourite colour*, Red|Blue");
    expect(question).toMatchObject({
      title: "Favourite colour",
      type: "multiple_choice",
      options: ["Red", "Blue"],
      required: true,
    });
  });

  it("turns # lines into headings", () => {
    expect(textToDocJson("# Hi").content[0]).toMatchObject({ type: "heading", attrs: { level: 1 } });
  });

  it("imports spreadsheet question rows with a header", () => {
    const questions = rowsToQuestions([
      ["Question", "Options", "Required"],
      ["Favourite colour", "Red|Blue", "yes"],
      ["Age", "", "no"],
    ]);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ title: "Favourite colour", type: "multiple_choice", required: true });
    expect(questions[1]).toMatchObject({ title: "Age", type: "short_answer", required: false });
  });

  it("extracts Word and OpenDocument paragraph text", () => {
    const word = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word text</w:t></w:r></w:p></w:body></w:document>';
    const odt = '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:p>Open text</text:p></office:text></office:body></office:document-content>';
    expect(extractWordDocumentTextFromXml(word)).toBe("Word text");
    expect(extractOpenDocumentTextFromXml(odt)).toBe("Open text");
  });

  it("extracts text from a PowerPoint slide", () => {
    const xml = '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:spTree><a:p><a:r><a:t>Title</a:t></a:r></a:p><a:p><a:r><a:t>Body text</a:t></a:r></a:p></p:spTree></p:sld>';
    expect(extractPowerPointSlideFromXml(xml)).toEqual({ title: "Title", body: "Body text" });
  });

  it("converts common RTF text controls", () => {
    expect(rtfToText("{\\rtf1\\ansi Hello\\par world}")).toBe("Hello\nworld");
  });

  it("extracts selectable text from a simple PDF page", () => {
    const pdf = [
      "%PDF-1.4",
      "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
      "3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj",
      "4 0 obj << /Length 31 >> stream",
      "BT (Hello from PDF) Tj ET",
      "endstream endobj",
      "%%EOF",
    ].join("\n");
    expect(extractPdfPages(new TextEncoder().encode(pdf))).toEqual(["Hello from PDF"]);
  });
});
