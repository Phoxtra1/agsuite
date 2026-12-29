import { EditorContent, type Editor } from "@tiptap/react";
import {
  useMemo,
  useRef,
  useEffect,
  useState,
  useLayoutEffect,
  useCallback,
} from "react";
import {
  ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut,
} from "@/components/ui/context-menu";
import { toast } from "@/hooks/use-toast";

/* ================================================================== */
/* Types                                                              */
/* ================================================================== */

export type PageSize =
  | "A3" | "A4" | "A5" | "A6"
  | "Letter" | "Legal" | "Tabloid" | "Statement"
  | "Custom";

export type PageMargin = "narrow" | "normal" | "moderate" | "wide" | "custom";
export type PageOrientation = "portrait" | "landscape";
export type ViewMode = "print" | "web" | "reading";

export type OverlayWrap = "inline" | "square" | "tight" | "behind" | "front";
export type OverlayLayer = "front" | "behind";
export type OverlayKind =
  | "shape" | "textbox" | "image" | "object" | "signature" | "signatureDraw";

export interface OverlayItem {
  id: string;
  kind: OverlayKind;
  page?: number;
  x: number; y: number; w: number; h: number;
  rotation?: number;
  layer?: OverlayLayer;
  wrap?: OverlayWrap;
  zIndex?: number;
  // Optional crop (normalized 0..1 of natural image dimensions)
  crop?: { x: number; y: number; w: number; h: number };
  align?: "left" | "center" | "right";
  shape?: "rect" | "ellipse" | "line" | "arrow" | "triangle" | "star";
  fill?: string; stroke?: string; strokeWidth?: number;
  text?: string; fontSize?: number; fontFamily?: string;
  color?: string;
  src?: string; alt?: string;
  svgPath?: string; viewBox?: string;
}

export interface TextWatermark {
  text: string; color?: string; opacity?: number;
  angle?: number; fontSize?: number; fontWeight?: number;
}
export interface ImageWatermark { src: string; opacity?: number; scale?: number; }

/** Per-side margins in px. When provided overrides preset margin. */
export interface CustomMargins {
  top: number; bottom: number; left: number; right: number;
}

export interface PageSettings {
  size: PageSize;
  orientation: PageOrientation;
  margin: PageMargin;
  columns: number;
  watermark?: string;
  pageBorder?: boolean;
  mode: ViewMode;
  header?: string;
  footer?: string;
  customSize?: { w: number; h: number };
  /** Legacy uniform margin (still honoured). Prefer `customMargins`. */
  customMargin?: number;
  customMargins?: CustomMargins;
  pageColor?: string;
  textWatermark?: TextWatermark;
  imageWatermark?: ImageWatermark;
  showPageNumbers?: boolean;
  /** "1,2,3" | "i,ii,iii" | "I,II,III" | "A,B,C" | "a,b,c" */
  pageNumberFormat?: "decimal" | "roman-lower" | "roman-upper" | "alpha-lower" | "alpha-upper";
  pageNumberStart?: number;
  /** Restrict watermark/header/footer to a page range (1-indexed, inclusive). */
  watermarkPages?: { from: number; to: number };
  headerPages?: { from: number; to: number };
  footerPages?: { from: number; to: number };
  /** Cover page: first page renders without header/footer/watermark. */
  coverPage?: boolean;
  /** Different first-page header/footer (Word-style). */
  differentFirstPage?: boolean;
  firstPageHeader?: string;
  firstPageFooter?: string;
  tableDefaults?: {
    borders?: boolean; borderColor?: string;
    borderWidth?: number; cellPadding?: number;
  };
}

export const DEFAULT_PAGE_SETTINGS: PageSettings = {
  size: "A4",
  orientation: "portrait",
  margin: "normal",
  columns: 1,
  watermark: "",
  pageBorder: false,
  mode: "print",
  header: "",
  footer: "",
  pageColor: "#ffffff",
  showPageNumbers: true,
  pageNumberFormat: "decimal",
  pageNumberStart: 1,
  coverPage: false,
  differentFirstPage: false,
  tableDefaults: { borders: true, borderColor: "#cbd5e1", borderWidth: 1, cellPadding: 6 },
};

/* ================================================================== */
/* Template presets (Amineva Intelligence)                            */
/* ================================================================== */

export type TemplateKey =
  | "businessProposal"
  | "pressRelease"
  | "companyProfile"
  | "letter"
  | "report"
  | "blank";

/**
 * Each template returns a *partial* PageSettings to merge into the document.
 * Templates configure the environment (size, margins, columns, header/footer,
 * page numbers) — text insertion is handled separately by the toolbar.
 */
export const TEMPLATE_PRESETS: Record<TemplateKey, Partial<PageSettings>> = {
  blank: {
    size: "A4", orientation: "portrait", margin: "normal", columns: 1,
    header: "", footer: "", showPageNumbers: true, coverPage: false,
  },
  businessProposal: {
    size: "A4", orientation: "portrait", margin: "wide", columns: 1,
    header: "Business Proposal",
    footer: "Confidential — {date}",
    showPageNumbers: true,
    coverPage: true,
    differentFirstPage: true,
    firstPageHeader: "",
    firstPageFooter: "",
  },
  pressRelease: {
    size: "Letter", orientation: "portrait", margin: "moderate", columns: 1,
    header: "FOR IMMEDIATE RELEASE",
    footer: "Page {pageNumber} of {totalPages}",
    showPageNumbers: false, // header carries identity; footer formats inline
  },
  companyProfile: {
    size: "A4", orientation: "portrait", margin: "normal", columns: 2,
    header: "Company Profile",
    footer: "{date} · Page {pageNumber}",
    showPageNumbers: false,
    coverPage: true,
    differentFirstPage: true,
  },
  letter: {
    size: "Letter", orientation: "portrait", margin: "wide", columns: 1,
    header: "", footer: "", showPageNumbers: false,
  },
  report: {
    size: "A4", orientation: "portrait", margin: "normal", columns: 1,
    header: "{date}",
    footer: "Page {pageNumber} of {totalPages}",
    showPageNumbers: true,
    coverPage: true,
    differentFirstPage: true,
    pageNumberFormat: "decimal",
  },
};

export function applyTemplate(
  current: PageSettings,
  key: TemplateKey,
): PageSettings {
  return { ...current, ...TEMPLATE_PRESETS[key] };
}

/* ================================================================== */
/* Constants                                                          */
/* ================================================================== */

const SIZES: Record<Exclude<PageSize, "Custom">, [number, number]> = {
  A3: [1123, 1587], A4: [794, 1123], A5: [559, 794], A6: [397, 559],
  Letter: [816, 1056], Legal: [816, 1344], Tabloid: [1056, 1632], Statement: [528, 816],
};

const MARGIN_PRESETS: Record<Exclude<PageMargin, "custom">, number> = {
  narrow: 32,
  normal: 64,
  moderate: 80,
  wide: 96,
};

const HEADER_BAND = 36;
const FOOTER_BAND = 36;
const PAGE_GAP = 24;

/* ================================================================== */
/* Helpers                                                            */
/* ================================================================== */

function resolveSize(s: PageSettings): [number, number] {
  if (s.size === "Custom" && s.customSize?.w && s.customSize?.h) {
    return [s.customSize.w, s.customSize.h];
  }
  // Back-compat: customSize was previously honoured for any size
  if (s.customSize?.w && s.customSize?.h && s.size === "Custom") {
    return [s.customSize.w, s.customSize.h];
  }
  const key = (s.size === "Custom" ? "A4" : s.size) as Exclude<PageSize, "Custom">;
  let [w, h] = SIZES[key];
  if (s.orientation === "landscape") [w, h] = [h, w];
  return [w, h];
}

function resolveMargins(s: PageSettings): CustomMargins {
  // Highest priority: per-side custom margins
  if (s.margin === "custom" && s.customMargins) return s.customMargins;
  // Legacy uniform custom margin
  if (typeof s.customMargin === "number") {
    const m = s.customMargin;
    return { top: m, bottom: m, left: m, right: m };
  }
  const m = MARGIN_PRESETS[s.margin as Exclude<PageMargin, "custom">] ?? MARGIN_PRESETS.normal;
  return { top: m, bottom: m, left: m, right: m };
}

function toRoman(n: number, upper = true): string {
  const map: [number, string][] = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
    [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let out = "", x = Math.max(1, Math.floor(n));
  for (const [v, s] of map) { while (x >= v) { out += s; x -= v; } }
  return upper ? out : out.toLowerCase();
}
function toAlpha(n: number, upper = true): string {
  // 1 -> A, 26 -> Z, 27 -> AA
  let x = Math.max(1, Math.floor(n)), s = "";
  while (x > 0) { const r = (x - 1) % 26; s = String.fromCharCode(65 + r) + s; x = Math.floor((x - 1) / 26); }
  return upper ? s : s.toLowerCase();
}
function formatPageNumber(n: number, fmt: PageSettings["pageNumberFormat"]): string {
  switch (fmt) {
    case "roman-upper": return toRoman(n, true);
    case "roman-lower": return toRoman(n, false);
    case "alpha-upper": return toAlpha(n, true);
    case "alpha-lower": return toAlpha(n, false);
    default: return String(n);
  }
}

function applyTokens(
  tpl: string,
  ctx: { page: string; total: string; date: string },
) {
  return (tpl || "")
    .replace(/\{pageNumber\}/g, ctx.page)
    .replace(/\{totalPages\}/g, ctx.total)
    .replace(/\{date\}/g, ctx.date);
}

function inRange(page1Indexed: number, range?: { from: number; to: number }) {
  if (!range) return true;
  return page1Indexed >= range.from && page1Indexed <= range.to;
}

/* ================================================================== */
/* Overlay z-order helpers (pure)                                     */
/* ================================================================== */

export function bringForward(items: OverlayItem[], id: string): OverlayItem[] {
  return items.map((o) => o.id === id ? { ...o, zIndex: (o.zIndex ?? 1) + 1 } : o);
}
export function sendBackward(items: OverlayItem[], id: string): OverlayItem[] {
  return items.map((o) => o.id === id ? { ...o, zIndex: Math.max(0, (o.zIndex ?? 1) - 1) } : o);
}
export function bringToFront(items: OverlayItem[], id: string): OverlayItem[] {
  const max = items.reduce((m, o) => Math.max(m, o.zIndex ?? 1), 1);
  return items.map((o) => o.id === id ? { ...o, zIndex: max + 1, layer: "front" } : o);
}
export function sendToBack(items: OverlayItem[], id: string): OverlayItem[] {
  const min = items.reduce((m, o) => Math.min(m, o.zIndex ?? 1), 1);
  return items.map((o) => o.id === id ? { ...o, zIndex: Math.max(0, min - 1), layer: "behind" } : o);
}

/* ================================================================== */
/* Overlay rendering                                                  */
/* ================================================================== */

function OverlayLayerView({
  items, layer, pageIndex, onChange, selectedId, onSelect,
}: {
  items: OverlayItem[];
  layer: OverlayLayer;
  pageIndex: number;
  onChange?: (items: OverlayItem[]) => void;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
}) {
  const filtered = items.filter(
    (o) => (o.layer ?? "front") === layer && ((o.page ?? 1) - 1) === pageIndex,
  );
  if (!filtered.length) return null;
  return (
    <div
      aria-hidden={layer === "behind" ? true : undefined}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: layer === "behind" ? 0 : 5,
      }}
    >
      {filtered.map((o) => (
        <OverlayItemView
          key={o.id}
          item={o}
          selected={selectedId === o.id}
          onSelect={() => onSelect?.(o.id)}
          onChange={(patch) =>
            onChange?.(items.map((x) => (x.id === o.id ? { ...x, ...patch } : x)))
          }
        />
      ))}
    </div>
  );
}

function OverlayItemView({
  item,
  selected,
  onSelect,
  onChange,
}: {
  item: OverlayItem;
  selected?: boolean;
  onSelect?: () => void;
  onChange?: (patch: Partial<OverlayItem>) => void;
}) {
  const base: React.CSSProperties = {
    position: "absolute",
    left: item.x, top: item.y, width: item.w, height: item.h,
    transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
    zIndex: item.zIndex,
    outline: selected ? "2px solid #2563eb" : undefined,
    cursor: "move",
    pointerEvents: "auto",
  };

  // Drag-to-move (only when onChange supplied — editor mode)
  const onMouseDown = (e: React.MouseEvent) => {
    if (!onChange) return;
    e.stopPropagation();
    onSelect?.();
    const startX = e.clientX, startY = e.clientY;
    const ox = item.x, oy = item.y;
    const move = (ev: MouseEvent) =>
      onChange({ x: ox + (ev.clientX - startX), y: oy + (ev.clientY - startY) });
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Resize handle (bottom-right)
  const ResizeHandle = onChange && selected ? (
    <div
      onMouseDown={(e) => {
        e.stopPropagation();
        const sx = e.clientX, sy = e.clientY;
        const ow = item.w, oh = item.h;
        const move = (ev: MouseEvent) =>
          onChange({ w: Math.max(20, ow + (ev.clientX - sx)), h: Math.max(20, oh + (ev.clientY - sy)) });
        const up = () => {
          window.removeEventListener("mousemove", move);
          window.removeEventListener("mouseup", up);
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", up);
      }}
      style={{
        position: "absolute", right: -6, bottom: -6, width: 12, height: 12,
        background: "#2563eb", borderRadius: 2, cursor: "nwse-resize", zIndex: 10,
      }}
    />
  ) : null;

  switch (item.kind) {
    case "shape": {
      const stroke = item.stroke ?? "#0f172a";
      const sw = item.strokeWidth ?? 2;
      const fill = item.fill ?? "transparent";
      return (
        <div style={base} onMouseDown={onMouseDown}>
          <svg width="100%" height="100%" viewBox={`0 0 ${item.w} ${item.h}`}>
            {item.shape === "ellipse" && (
              <ellipse cx={item.w / 2} cy={item.h / 2} rx={item.w / 2 - sw} ry={item.h / 2 - sw} fill={fill} stroke={stroke} strokeWidth={sw} />
            )}
            {item.shape === "line" && (
              <line x1={0} y1={item.h / 2} x2={item.w} y2={item.h / 2} stroke={stroke} strokeWidth={sw} />
            )}
            {item.shape === "arrow" && (
              <g stroke={stroke} strokeWidth={sw} fill={stroke}>
                <line x1={0} y1={item.h / 2} x2={item.w - 10} y2={item.h / 2} />
                <polygon points={`${item.w - 10},${item.h / 2 - 6} ${item.w},${item.h / 2} ${item.w - 10},${item.h / 2 + 6}`} />
              </g>
            )}
            {item.shape === "triangle" && (
              <polygon points={`${item.w / 2},0 ${item.w},${item.h} 0,${item.h}`} fill={fill} stroke={stroke} strokeWidth={sw} />
            )}
            {item.shape === "star" && (
              <polygon
                points={(() => {
                  const cx = item.w / 2, cy = item.h / 2;
                  const rO = Math.min(item.w, item.h) / 2 - sw;
                  const rI = rO / 2.5;
                  const pts: string[] = [];
                  for (let i = 0; i < 10; i++) {
                    const r = i % 2 === 0 ? rO : rI;
                    const a = (Math.PI / 5) * i - Math.PI / 2;
                    pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
                  }
                  return pts.join(" ");
                })()}
                fill={fill} stroke={stroke} strokeWidth={sw}
              />
            )}
            {(!item.shape || item.shape === "rect") && (
              <rect x={sw / 2} y={sw / 2} width={item.w - sw} height={item.h - sw} fill={fill} stroke={stroke} strokeWidth={sw} />
            )}
          </svg>
          {ResizeHandle}
        </div>
      );
    }
    case "textbox":
    case "signature":
      return (
        <div
          onMouseDown={onMouseDown}
          style={{
            ...base, padding: 6,
            border: item.kind === "textbox" ? "1px dashed #94a3b8" : "none",
            color: item.color ?? "#0f172a",
            fontFamily: item.fontFamily ?? "inherit",
            fontSize: item.fontSize ?? 14,
            textAlign: item.align ?? "left",
            background: item.fill ?? "transparent",
            overflow: "hidden",
            fontStyle: item.kind === "signature" ? "italic" : undefined,
          }}
        >
          {item.text}
          {ResizeHandle}
        </div>
      );
    case "image":
    case "object": {
      // Crop via clip-path inset on a wrapping div; image scaled to overlay box.
      const clip = item.crop
        ? `inset(${item.crop.y * 100}% ${(1 - item.crop.x - item.crop.w) * 100}% ${(1 - item.crop.y - item.crop.h) * 100}% ${item.crop.x * 100}%)`
        : undefined;
      return (
        <div style={base} onMouseDown={onMouseDown}>
          <img
            src={item.src}
            alt={item.alt ?? ""}
            draggable={false}
            style={{
              width: "100%", height: "100%", objectFit: "contain",
              clipPath: clip,
              userSelect: "none",
            }}
          />
          {ResizeHandle}
        </div>
      );
    }
    case "signatureDraw":
      return (
        <div style={base} onMouseDown={onMouseDown}>
          <svg width="100%" height="100%" viewBox={item.viewBox ?? `0 0 ${item.w} ${item.h}`}>
            <path d={item.svgPath ?? ""} fill="none"
                  stroke={item.color ?? "#0f172a"} strokeWidth={item.strokeWidth ?? 2} />
          </svg>
          {ResizeHandle}
        </div>
      );
  }
}

/* ================================================================== */
/* Watermark                                                          */
/* ================================================================== */

function WatermarkLayer({ settings, w }: { settings: PageSettings; w: number }) {
  return (
    <>
      {settings.imageWatermark?.src && (
        <div aria-hidden className="pointer-events-none select-none"
             style={{ position: "absolute", inset: 0, display: "flex",
                      alignItems: "center", justifyContent: "center", zIndex: 0 }}>
          <img src={settings.imageWatermark.src} alt=""
               style={{ width: (settings.imageWatermark.scale ?? 0.6) * w,
                        opacity: settings.imageWatermark.opacity ?? 0.08 }} />
        </div>
      )}
      {(settings.textWatermark?.text || settings.watermark) && (
        <div aria-hidden className="pointer-events-none select-none"
             style={{
               position: "absolute", inset: 0, display: "flex",
               alignItems: "center", justifyContent: "center",
               transform: `rotate(${settings.textWatermark?.angle ?? -30}deg)`,
               color: settings.textWatermark?.color ?? "rgba(15,23,42,0.07)",
               opacity: settings.textWatermark?.opacity ?? 1,
               fontSize: settings.textWatermark?.fontSize ?? 96,
               fontWeight: settings.textWatermark?.fontWeight ?? 800,
               letterSpacing: 4, zIndex: 0,
             }}>
          {settings.textWatermark?.text || settings.watermark}
        </div>
      )}
    </>
  );
}

/* ================================================================== */
/* Page chrome (header / footer)                                      */
/* ================================================================== */

function PageChrome({
  pageIndex, pageCount, settings, margins,
  onHeaderChange, onFooterChange, today,
}: {
  pageIndex: number;
  pageCount: number;
  settings: PageSettings;
  margins: CustomMargins;
  onHeaderChange?: (s: string) => void;
  onFooterChange?: (s: string) => void;
  today: string;
}) {
  const pageOneIndexed = pageIndex + 1;
  const isFirst = pageIndex === 0;
  const isCover = settings.coverPage && isFirst;

  // Cover page intentionally renders no chrome.
  if (isCover) return null;

  const showHeader = inRange(pageOneIndexed, settings.headerPages);
  const showFooter = inRange(pageOneIndexed, settings.footerPages);

  const headerText = settings.differentFirstPage && isFirst
    ? (settings.firstPageHeader ?? "")
    : (settings.header ?? "");
  const footerText = settings.differentFirstPage && isFirst
    ? (settings.firstPageFooter ?? "")
    : (settings.footer ?? "");

  const pageNumDisplay = formatPageNumber(
    (settings.pageNumberStart ?? 1) + pageIndex - (settings.coverPage ? 1 : 0),
    settings.pageNumberFormat,
  );
  const totalDisplay = formatPageNumber(
    pageCount - (settings.coverPage ? 1 : 0),
    settings.pageNumberFormat,
  );
  const ctx = { page: pageNumDisplay, total: totalDisplay, date: today };

  // Only first non-cover page is editable for header/footer (matches Word behaviour
  // where edits to the master header propagate). isEditableHere == on the first
  // page that actually renders chrome.
  const isEditableHere = pageIndex === (settings.coverPage ? 1 : 0);

  return (
    <>
      {showHeader && (
        <div
          contentEditable={isEditableHere}
          suppressContentEditableWarning
          onBlur={(e) => isEditableHere && onHeaderChange?.(e.currentTarget.textContent || "")}
          className="text-[11px] text-gray-500 outline-none"
          style={{
            position: "absolute",
            top: 0, left: 0, right: 0,
            height: HEADER_BAND,
            padding: `8px ${margins.right}px 4px ${margins.left}px`,
            borderBottom: "1px solid #e5e7eb",
            background: settings.pageColor ?? "#ffffff",
            zIndex: 3,
            display: "flex", alignItems: "center",
          }}
          data-placeholder={isEditableHere ? "Click to edit header" : undefined}
        >
          {applyTokens(headerText, ctx)}
        </div>
      )}

      {showFooter && (
        <div
          contentEditable={isEditableHere}
          suppressContentEditableWarning
          onBlur={(e) => isEditableHere && onFooterChange?.(e.currentTarget.textContent || "")}
          className="text-[11px] text-gray-500 outline-none"
          style={{
            position: "absolute",
            bottom: 0, left: 0, right: 0,
            height: FOOTER_BAND,
            padding: `4px ${margins.right}px 8px ${margins.left}px`,
            borderTop: "1px solid #e5e7eb",
            background: settings.pageColor ?? "#ffffff",
            zIndex: 3,
            display: "flex", alignItems: "center", justifyContent: "space-between",
            gap: 16,
          }}
          data-placeholder={isEditableHere ? "Click to edit footer" : undefined}
        >
          <span>{applyTokens(footerText, ctx)}</span>
          {settings.showPageNumbers !== false && (
            <span>Page {pageNumDisplay} of {totalDisplay}</span>
          )}
        </div>
      )}
    </>
  );
}

/* ================================================================== */
/* Main canvas                                                        */
/* ================================================================== */

export interface PageCanvasProps {
  editor: Editor | null;
  settings: PageSettings;
  zoom: number;
  surfaceRef?: React.RefObject<HTMLDivElement>;
  onHeaderChange?: (s: string) => void;
  onFooterChange?: (s: string) => void;
  overlays?: OverlayItem[];
  /** When provided, overlays become editable (drag / resize). */
  onOverlaysChange?: (items: OverlayItem[]) => void;
  /** Bubble selected overlay id up so the toolbar can show object controls. */
  selectedOverlayId?: string | null;
  onSelectOverlay?: (id: string | null) => void;
  /** Receives the live pageCount so the host can hide its own counter. */
  onPageCountChange?: (count: number) => void;
}

export function PageCanvas({
  editor,
  settings,
  zoom,
  surfaceRef,
  onHeaderChange,
  onFooterChange,
  overlays = [],
  onOverlaysChange,
  selectedOverlayId,
  onSelectOverlay,
  onPageCountChange,
}: PageCanvasProps) {
  const [w, h] = resolveSize(settings);
  const margins = resolveMargins(settings);
  const today = new Date().toLocaleDateString();

  const innerTop = HEADER_BAND + margins.top / 2;
  const innerBottom = FOOTER_BAND + margins.bottom / 2;
  const innerHeight = Math.max(120, h - innerTop - innerBottom);
  const innerWidth = w - margins.left - margins.right;

  /* ---- Measure editor content for auto-pagination ------------------ */

  const editorWrapRef = useRef<HTMLDivElement | null>(null);
  const [contentHeight, setContentHeight] = useState(innerHeight);

  useLayoutEffect(() => {
    if (!editorWrapRef.current) return;
    const el = editorWrapRef.current;
    const measure = () => {
      const next = el.scrollHeight;
      setContentHeight((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const onUpdate = () => requestAnimationFrame(measure);
    editor?.on("update", onUpdate);
    editor?.on("transaction", onUpdate);
    return () => {
      ro.disconnect();
      editor?.off("update", onUpdate);
      editor?.off("transaction", onUpdate);
    };
  }, [editor, innerHeight, innerWidth]);

  /* ---- Push blocks that cross a page boundary to the next page ---- */
  const [flowHeight, setFlowHeight] = useState(0);

  useLayoutEffect(() => {
    if (!editorWrapRef.current || settings.mode !== "print") return;
    const wrap = editorWrapRef.current;
    const pmRoot = wrap.querySelector<HTMLElement>(".ProseMirror");
    if (!pmRoot) return;
    // One physical sheet step in editor-local coordinates.
    const pageStep = h + PAGE_GAP;
    const scale = zoom || 1;

    let running = false;
    // A ProseMirror split changes the block tree, but often leaves the total
    // editor height unchanged. ResizeObserver therefore is not guaranteed to
    // run another pagination pass. Remember that a structural split must be
    // followed by a fresh measurement after the current pass releases its lock.
    let rerunAfterCurrentPass = false;

    const rebalance = () => {
      if (running) return;
      running = true;
      try {
        const children = Array.from(pmRoot.children) as HTMLElement[];
        // 1. Reset every previously injected offset so layout is measured raw.
        children.forEach((c) => {
          if (c.dataset.pcPushed) {
            c.style.marginTop = c.dataset.pcOrigMt || "";
            delete c.dataset.pcOrigMt;
            delete c.dataset.pcPushed;
          }
        });

        // 2. Walk in document order, re-measuring live (unscaled) after each
        //    push so the cascade is always based on real CSS layout pixels.
        let forceNextPage = false;
        for (const child of children) {
          const rootTop = pmRoot.getBoundingClientRect().top;
          const rect = child.getBoundingClientRect();
          const top = (rect.top - rootTop) / scale;
          const height = rect.height / scale;
          const isBreak =
            child.hasAttribute("data-page-break") || child.classList.contains("page-break");

          const page = Math.max(0, Math.floor((top + 0.5) / pageStep));
          const pageBottom = page * pageStep + innerHeight;

          const pageStart = page * pageStep;
          const startsAtPageTop = Math.abs(top - pageStart) <= 3;
          const crossesPageBottom = height > 0 && top + height > pageBottom - 0.5;
          // A normal block that does not fit in the remaining page space moves
          // intact to the next sheet. Oversized paragraphs are handled below by
          // splitting at a real rendered line boundary instead of overflowing.
          const needsPush =
            forceNextPage ||
            (crossesPageBottom && !startsAtPageTop && height > 0);

          if (needsPush && !isBreak) {
            const targetTop = (page + 1) * pageStep;
            const push = targetTop - top;
            if (push > 0.5) {
              const isContinuation = child.getAttribute("data-page-continuation") === "true";
              const computedMt = isContinuation ? 0 : (parseFloat(getComputedStyle(child).marginTop) || 0);
              child.dataset.pcOrigMt = child.style.marginTop || "";
              child.dataset.pcPushed = "1";
              let nextMt = computedMt + push;
              child.style.marginTop = `${nextMt}px`;

              // Compensate for any CSS margin collapse against the previous sibling.
              const afterTop = (child.getBoundingClientRect().top - pmRoot.getBoundingClientRect().top) / scale;
              const delta = targetTop - afterTop;
              if (Math.abs(delta) > 0.5) {
                nextMt = Math.max(0, nextMt + delta);
                child.style.marginTop = `${nextMt}px`;
              }
            }
          }

          forceNextPage = isBreak;
        }

        // 3. Split an unusually long paragraph at the first line that would
        // cross the printable page boundary. This keeps every rendered line
        // inside the sheet and lets the continuation flow onto the next page.
        if (editor) {
          const rootTop = pmRoot.getBoundingClientRect().top;
          let splitAt: number | null = null;
          let splitNodeType: any = null;

          for (const block of children) {
            // Inspect every top-level content block, not only paragraphs. A
            // heading, list, quote, or table cell can also contain the line
            // that crosses the printable boundary.
            if (!block.textContent?.trim()) continue;
            const rect = block.getBoundingClientRect();
            const top = (rect.top - rootTop) / scale;
            const height = rect.height / scale;
            if (height <= innerHeight + 1) continue;

            const page = Math.max(0, Math.floor((top + 0.5) / pageStep));
            const pageBottomLocal = page * pageStep + innerHeight;
            let currentLineTop: number | null = null;
            let currentLineStart: number | null = null;
            const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
            let textNode = walker.nextNode() as Text | null;

            while (textNode && splitAt === null) {
              for (let offset = 0; offset < textNode.length; offset++) {
                const range = document.createRange();
                range.setStart(textNode, offset);
                range.setEnd(textNode, offset + 1);
                const charRect = range.getBoundingClientRect();
                if (!charRect.height) continue;

                const charTopLocal = (charRect.top - rootTop) / scale;
                const charBottomLocal = (charRect.bottom - rootTop) / scale;

                if (currentLineTop === null || Math.abs(charTopLocal - currentLineTop) > 1) {
                  currentLineTop = charTopLocal;
                  try {
                    const candidate = editor.view.posAtDOM(textNode, offset);
                    const resolved = editor.state.doc.resolve(candidate);
                    if (resolved.parent.isTextblock) {
                      currentLineStart = candidate;
                      splitNodeType = resolved.parent.type;
                    }
                  } catch {
                    currentLineStart = null;
                    splitNodeType = null;
                  }
                }

                if (charBottomLocal > pageBottomLocal - 0.5) {
                  splitAt = currentLineStart;
                  break;
                }
              }
              if (splitAt !== null) break;
              textNode = walker.nextNode() as Text | null;
            }

            if (splitAt !== null && splitNodeType) {
              let blockStart = -1;
              let blockNodeSize = 0;
              editor.state.doc.descendants((node, pos) => {
                if (editor.view.nodeDOM(pos) === block) {
                  blockStart = pos;
                  blockNodeSize = node.nodeSize;
                  return false;
                }
                return true;
              });
              const blockEnd = blockStart + blockNodeSize;
              if (blockStart >= 0 && splitAt > blockStart + 1 && splitAt < blockEnd - 1) {
                try {
                  const tr = editor.state.tr.split(splitAt, 1, [
                    { type: splitNodeType, attrs: { pageContinuation: true } },
                  ]);
                  // The continuation must be measured and flowed again. Without
                  // this explicit pass it can remain directly below the split
                  // line and spill through the page footer/border.
                  rerunAfterCurrentPass = true;
                  editor.view.dispatch(tr);
                  return;
                } catch {
                  // If the current selection/schema cannot be split safely,
                  // leave the document untouched rather than risk data loss.
                }
              }
            }
          }
        }

        // 4. Report the flowed height (unscaled) so the page count matches reality.
        const last = children[children.length - 1];
        if (last) {
          const rootTop = pmRoot.getBoundingClientRect().top;
          const r = last.getBoundingClientRect();
          setFlowHeight((r.top - rootTop + r.height) / scale);
        } else {
          setFlowHeight(0);
        }
      } finally {
        // Release on the next frame so observer callbacks caused by our own
        // margin writes are ignored. If this pass split a text block, schedule
        // one deterministic follow-up pass even when the measured height did
        // not change enough to trigger ResizeObserver.
        requestAnimationFrame(() => {
          running = false;
          if (rerunAfterCurrentPass) {
            rerunAfterCurrentPass = false;
            requestAnimationFrame(rebalance);
          }
        });
      }
    };

    rebalance();
    const ro = new ResizeObserver(() => requestAnimationFrame(rebalance));
    ro.observe(pmRoot);
    const onUpdate = () => requestAnimationFrame(rebalance);
    editor?.on("update", onUpdate);
    editor?.on("transaction", onUpdate);
    return () => {
      ro.disconnect();
      editor?.off("update", onUpdate);
      editor?.off("transaction", onUpdate);
    };
  }, [editor, innerHeight, settings.mode, h, margins.top, margins.bottom, zoom]);

  // Hard page breaks: `<div data-page-break></div>` OR `.page-break`.
  const hardBreaks = useMemo(() => {
    if (!editor) return 0;
    const html = editor.getHTML();
    const m = html.match(/data-page-break|class="[^"]*page-break/g);
    return m?.length ?? 0;
  }, [editor, editor?.state]);

  const pageStepPx = h + PAGE_GAP;
  const measuredFlow = Math.max(flowHeight, contentHeight > innerHeight ? 0 : contentHeight);
  const overflowPages = Math.max(1, Math.floor(Math.max(0, measuredFlow - 1) / pageStepPx) + 1);
  const contentPages = Math.max(overflowPages, hardBreaks + 1);

  // Cover page is its own physical sheet, prepended to content pages.
  const pageCount = contentPages + (settings.coverPage ? 1 : 0);

  // Notify host so it can suppress any legacy external page counter.
  useEffect(() => { onPageCountChange?.(pageCount); }, [pageCount, onPageCountChange]);

  /* ---- Web (flat) mode --------------------------------------------- */

  if (settings.mode === "web") {
    return (
      <div
        ref={surfaceRef}
        className="doc-canvas mx-auto text-gray-900 rounded-lg shadow-sm border border-border"
        style={{
          width: "min(960px, 100%)",
          padding: 48,
          background: settings.pageColor ?? "#ffffff",
        }}
      >
        <EditorContent editor={editor} />
      </div>
    );
  }

  /* ---- Print mode -------------------------------------------------- */

  const tableCss = settings.tableDefaults?.borders === false
    ? ``
    : `.doc-canvas table, .doc-canvas th, .doc-canvas td {
        border: ${settings.tableDefaults?.borderWidth ?? 1}px solid ${settings.tableDefaults?.borderColor ?? "#cbd5e1"};
        border-collapse: collapse;
        padding: ${settings.tableDefaults?.cellPadding ?? 6}px;
      }
      .doc-canvas table { width: 100%; table-layout: fixed; }
      .doc-canvas img, .doc-canvas figure, .doc-canvas video {
        max-width: 100%;
        height: auto;
        display: block;
      }
      .doc-canvas figure { margin: 8px 0; }
      .doc-canvas .ProseMirror { outline: none; min-height: 100%; display: flow-root; }
      .doc-canvas .ProseMirror p[data-page-continuation="true"]:not([data-pc-pushed="1"]) {
        margin-top: 0;
      }
      /* Prevent block content from straddling the page border — jump to next */
      .doc-canvas .ProseMirror > * {
        break-inside: avoid-page;
        page-break-inside: avoid;
        orphans: 3;
        widows: 3;
      }
      .doc-canvas .ProseMirror h1,
      .doc-canvas .ProseMirror h2,
      .doc-canvas .ProseMirror h3 {
        break-after: avoid-page;
        page-break-after: avoid;
      }
      .doc-canvas .page-break, .doc-canvas [data-page-break] {
        break-after: page;
        page-break-after: always;
        border: 0;
        height: 0;
        margin: 0;
      }
      /* Image wrap support inside the editor */
      .doc-canvas img[data-wrap="square"], .doc-canvas figure[data-wrap="square"] { float: left; margin: 0 12px 8px 0; }
      .doc-canvas img[data-wrap="tight"],  .doc-canvas figure[data-wrap="tight"]  { float: right; margin: 0 0 8px 12px; shape-outside: margin-box; }
      .doc-canvas img[data-wrap="behind"], .doc-canvas figure[data-wrap="behind"] { position: relative; z-index: -1; opacity: .85; }
      .doc-canvas img[data-wrap="front"],  .doc-canvas figure[data-wrap="front"]  { position: relative; z-index: 10; }`;

  const stackHeight = pageCount * h + (pageCount - 1) * PAGE_GAP;

  // When a cover page is active, the editor content visually starts on the
  // second physical sheet — offset its absolute top accordingly.
  const editorTopOffset = (settings.coverPage ? (h + PAGE_GAP) : 0) + innerTop;

  return (
    <div
      ref={surfaceRef}
      className="flex flex-col items-center"
      style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
      onMouseDown={() => onSelectOverlay?.(null)}
    >
      <style>{tableCss}
        {`@media print {
          @page { size: ${w}px ${h}px; margin: 0; }
          .doc-page-frame:not(:last-child) { break-after: page; }
          .doc-page-frame { box-shadow: none !important; border: 0 !important; }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            background: #ffffff !important;
          }
        }`}
      </style>

      {/* Multi-page stack: one white sheet frame per page, each with its own chrome */}
      <div
        className="relative"
        style={{ width: w, height: stackHeight, margin: "0 auto" }}
      >
        {/* Render opaque page gap covers so overflowing text never shows between sheets */}
        {Array.from({ length: pageCount - 1 }).map((_, gapIdx) => (
          <div
            key={`gap-cover-${gapIdx}`}
            className="absolute left-[-100px] right-[-100px] print:hidden"
            style={{
              top: (gapIdx + 1) * h + gapIdx * PAGE_GAP,
              height: PAGE_GAP,
              background: "color-mix(in srgb, hsl(var(--muted)) 30%, hsl(var(--background)))",
              zIndex: 4, // Sit above absolute text canvas (zIndex 2) and margin masks (zIndex 3)
              pointerEvents: "none", // Let clicks pass through to selection/editor
            }}
          />
        ))}

        {Array.from({ length: pageCount }).map((_, i) => {
          const isLast = i === pageCount - 1;
          const isCover = settings.coverPage && i === 0;

          const insertBreakHere = () => {
            if (!editor) return;
            editor.chain().focus().insertContent('<div data-page-break></div><p></p>').run();
            toast({ title: "Page break inserted" });
          };

          const deletePage = () => {
            if (!editor) return;
            if (pageCount <= 1) {
              toast({ title: "Cannot delete the only page in the document.", variant: "destructive" as any });
              return;
            }

            const wrap = editorWrapRef.current;
            if (!wrap) return;
            const pmRoot = wrap.querySelector<HTMLElement>(".ProseMirror");
            if (!pmRoot) return;

            const scale = zoom || 1;
            const startY = i * (h + PAGE_GAP);
            const endY = startY + innerHeight;
            const wrapTop = wrap.getBoundingClientRect().top;

            const tr = editor.state.tr;
            let deletedCount = 0;
            const rangesToDelete: { from: number; to: number }[] = [];

            editor.state.doc.descendants((node, pos) => {
              if (node.isBlock && node.type.name !== "doc") {
                const domNode = editor.view.nodeDOM(pos) as HTMLElement;
                if (domNode) {
                  const r = domNode.getBoundingClientRect();
                  const top = (r.top - wrapTop) / scale;
                  const middle = top + (r.height / scale) / 2;

                  // If the middle of the element is on this page, queue it for deletion
                  if (middle >= startY && middle < endY) {
                    rangesToDelete.push({ from: pos, to: pos + node.nodeSize });
                  }
                }
                return false; // don't recurse into children
              }
              return true;
            });

            if (rangesToDelete.length > 0) {
              rangesToDelete.sort((a, b) => b.from - a.from);
              rangesToDelete.forEach((range) => {
                if (range.from >= 0 && range.to <= editor.state.doc.content.size) {
                  tr.delete(range.from, range.to);
                  deletedCount++;
                }
              });
            }

            if (deletedCount > 0) {
              editor.view.dispatch(tr);
              toast({ title: `Deleted page ${i + 1}` });
            } else {
              // Fallback to removing any page break or empty trailing content
              const html = editor.getHTML()
                .replace(/(<div[^>]*data-page-break[^>]*><\/div>\s*)+$/i, "")
                .replace(/(<hr[^>]*class="[^"]*page-break[^"]*"[^>]*\/?>\s*)+$/i, "");
              editor.commands.setContent(html);
              toast({ title: `Removed empty page elements` });
            }
          };

          const copyPageText = async () => {
            const wrap = editorWrapRef.current;
            if (!wrap) return;
            const pmRoot = wrap.querySelector<HTMLElement>(".ProseMirror");
            if (!pmRoot) return;
            const scale = zoom || 1;
            const startY = i * (h + PAGE_GAP);
            const endY = startY + innerHeight;
            const wrapTop = wrap.getBoundingClientRect().top;
            const parts: string[] = [];
            for (const child of Array.from(pmRoot.children) as HTMLElement[]) {
              const r = child.getBoundingClientRect();
              const top = (r.top - wrapTop) / scale;
              if (top + r.height / scale >= startY && top < endY) parts.push(child.innerText || "");
            }
            const text = parts.join("\n").trim();
            if (!text) { toast({ title: "This page is empty" }); return; }
            try { await navigator.clipboard.writeText(text); toast({ title: "Page text copied" }); }
            catch { toast({ title: "Copy failed", variant: "destructive" as any }); }
          };

          return (
          <ContextMenu key={i}>
            <ContextMenuTrigger asChild>
              <div
                className="doc-page-frame absolute"
                style={{
                  top: i * (h + PAGE_GAP),
                  left: 0,
                  width: w,
                  height: h,
                  background: settings.pageColor ?? "#ffffff",
                  boxShadow: "0 8px 24px rgba(15,23,42,0.12)",
                  border: settings.pageBorder ? "2px solid #0f172a" : "1px solid #e5e7eb",
                  overflow: "hidden",
                  color: "#0f172a",
                }}
              >
                {inRange(i + 1, settings.watermarkPages) && !(settings.coverPage && i === 0) && (
                  <WatermarkLayer settings={settings} w={w} />
                )}
                <OverlayLayerView items={overlays} layer="behind" pageIndex={i}
                  onChange={onOverlaysChange} selectedId={selectedOverlayId} onSelect={onSelectOverlay} />
                {/* Opaque inner top/bottom margin masks so text never passes behind page borders */}
                <div
                  aria-hidden
                  className="pointer-events-none"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    height: innerTop,
                    background: settings.pageColor ?? "#ffffff",
                    zIndex: 3,
                  }}
                />
                <div
                  aria-hidden
                  className="pointer-events-none"
                  style={{
                    position: "absolute",
                    bottom: 0,
                    left: 0,
                    right: 0,
                    height: innerBottom,
                    background: settings.pageColor ?? "#ffffff",
                    zIndex: 3,
                  }}
                />
                <PageChrome pageIndex={i} pageCount={pageCount} settings={settings} margins={margins}
                  onHeaderChange={onHeaderChange} onFooterChange={onFooterChange} today={today} />
                <OverlayLayerView items={overlays} layer="front" pageIndex={i}
                  onChange={onOverlaysChange} selectedId={selectedOverlayId} onSelect={onSelectOverlay} />
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-64">
              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                Page {i + 1} of {pageCount}{isCover ? " · Cover" : ""}
              </div>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={insertBreakHere}>
                Insert page break here
              </ContextMenuItem>
              <ContextMenuItem onSelect={copyPageText}>
                Copy page text
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => window.print()}>
                Print… <ContextMenuShortcut>Ctrl+P</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                disabled={pageCount <= 1}
                onSelect={deletePage}
                className={pageCount > 1 ? "text-destructive focus:text-destructive font-semibold" : ""}
              >
                Delete this page
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
          );
        })}

        {/* Single continuous editor overlay flowing across the page stack.
            Page chrome (header/footer) sits at z-index 3 with solid background
            to mask any content that lands in the header/footer bands. */}
        <div
          ref={editorWrapRef}
          className="doc-canvas absolute"
          style={{
            top: editorTopOffset,
            left: margins.left,
            width: innerWidth,
            minHeight: Math.max(innerHeight, stackHeight - editorTopOffset - innerBottom),
            zIndex: 2,
            columnCount: settings.columns > 1 ? settings.columns : undefined,
            columnGap: 32,
            color: "#0f172a",
          }}
          onMouseDown={(event) => {
            if (!editor || event.button !== 0) return;
            const target = event.target as HTMLElement;
            // Header/footer fields and floating objects keep their own interaction.
            if (target.closest('[contenteditable="true"]:not(.ProseMirror), [data-overlay-item="true"]')) return;

            // The page artwork is not itself editable. Translate a click in the
            // blank printable area into the nearest real ProseMirror position.
            const hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
            const position = hit?.pos ?? editor.state.doc.content.size;
            event.preventDefault();
            editor.chain().focus().setTextSelection(position).run();
          }}
        >
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}

export default PageCanvas;
