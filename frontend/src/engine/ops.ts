// The in-browser tools. Each takes files and options and returns one file. Runs in a Web Worker.
import { zipSync } from "fflate";
import { marked } from "marked";
import * as m from "mupdf";
import { splitRanges } from "../ranges";
import {
  append, arrange, bytes, fromLatin1, impose, isPdf, latin1, MM, objects, open, overlay, pages, PAPER, Pen, root, save, size, text, turn, UserError,
  type In, type Opts, type Out, type Placed,
} from "./core";
import { redact } from "./redact";

type Op = (files: In[], o: Opts) => Out | Promise<Out>;
type Box = { page: number; x: number; y: number; w: number; h: number };
const utf8 = new TextEncoder();
const RGB = m.ColorSpace.DeviceRGB;

const zip = (files: Record<string, Uint8Array>): Out => ({ data: zipSync(files, { level: 1 }), ext: ".zip" });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A box in page fractions -> display points. */
function rectOf(doc: m.PDFDocument, b: Box): m.Rect {
  if (!(b.page < doc.countPages())) throw new UserError("A selected area is on a page that doesn't exist");
  const [w, h] = size(doc.loadPage(b.page));
  return [b.x * w, b.y * h, (b.x + b.w) * w, (b.y + b.h) * h];
}

// --- organize --------------------------------------------------------------------------

function combined(files: In[]) {
  const doc = open(files[0]);
  for (const f of files.slice(1)) append(doc, open(f));
  return doc;
}
const merge: Op = (files) => save(combined(files));

const plan: Op = (files, o) => {
  const starts: number[] = [];
  let n = 0;
  for (const f of files) {
    starts.push(n);
    n += open(f).countPages();
  }
  const doc = combined(files);
  const refs = o.pages as { file: number; page: number; rotate: number; blank: boolean }[];
  arrange(doc, refs.map((r) => (r.blank ? -1 : starts[r.file] + r.page)));
  refs.forEach((r, i) => r.rotate && turn(doc, i, r.rotate));
  if (o.orientation === "portrait" || o.orientation === "landscape") {
    const wrong = pages(doc).some((i) => { const [w, h] = size(doc.loadPage(i)); return w !== h && w > h !== (o.orientation === "landscape"); });
    if (wrong) impose(doc, pages(doc).map((i) => {
      const [w, h] = size(doc.loadPage(i));
      const flip = w !== h && w > h !== (o.orientation === "landscape");
      const [sw, sh] = flip ? [h, w] : [w, h];
      return { w: sw, h: sh, items: [{ page: i, x: 0, y: 0, w: sw, h: sh }] };
    }));
  }
  return save(doc);
};

const split: Op = ([f], o) => {
  const ranges = splitRanges(o, open(f).countPages());
  if (!ranges.length) throw new UserError("Enter at least one page range");
  return zip(Object.fromEntries(ranges.map(([a, b], i) => {
    const doc = open(f);
    doc.rearrangePages(Array.from({ length: b - a + 1 }, (_, k) => a + k));
    return [`${String(i + 1).padStart(3, "0")}-${a === b ? `page-${a + 1}` : `pages-${a + 1}-${b + 1}`}.pdf`, save(doc).data];
  })));
};

const reverse: Op = ([f]) => {
  const doc = open(f);
  doc.rearrangePages(pages(doc).reverse());
  return save(doc);
};

const interleave: Op = (files, o) => {
  const a = open(files[0]).countPages(), b = open(files[1]).countPages();
  const doc = combined(files);
  const back = Array.from({ length: b }, (_, i) => a + (o.reverse ? b - 1 - i : i));
  doc.rearrangePages(Array.from({ length: Math.max(a, b) }, (_, i) => [...(i < a ? [i] : []), ...(i < b ? [back[i]] : [])]).flat());
  return { ...save(doc), note: a === b ? undefined : `The files have different page counts (${a} and ${b}), so the extra pages are at the end.` };
};

// --- images ------------------------------------------------------------------------------

/** Re-draw with the browser, which applies phone-camera rotation and drops EXIF data such as GPS location. */
async function cleanImage(f: In, keepAlpha = false): Promise<Uint8Array> {
  if (typeof OffscreenCanvas === "undefined") return f.data;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(new Blob([f.data as BlobPart]));
  } catch {
    throw new UserError(`“${f.name}” isn't an image this browser can read`);
  }
  const canvas = new OffscreenCanvas(bmp.width, bmp.height), ctx = canvas.getContext("2d")!;
  const png = keepAlpha || /\.png$/i.test(f.name);
  if (!keepAlpha) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, bmp.width, bmp.height);
  }
  ctx.drawImage(bmp, 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: png ? "image/png" : "image/jpeg", quality: 0.92 })).arrayBuffer());
}
const drawImage = (x: number, y: number, w: number, h: number) => `q ${w} 0 0 ${-h} ${x} ${y + h} cm /I Do Q\n`;

const images: Op = async (files, o) => {
  const doc = new m.PDFDocument();
  const margin = { none: 0, small: 18, large: 36 }[o.margin as string] ?? 0;
  for (const f of files) {
    const img = new m.Image(await cleanImage(f));
    const w = img.getWidth(), h = img.getHeight();
    const k = PAPER.a4[1] / Math.max(w, h);
    let [pw, ph] = PAPER[o.page_size] ?? [w * k + 2 * margin, h * k + 2 * margin];
    if (PAPER[o.page_size] && w > h) [pw, ph] = [ph, pw];
    const s = Math.min((pw - 2 * margin) / w, (ph - 2 * margin) / h);
    doc.insertPage(-1, doc.addPage([0, 0, pw, ph], 0, {}, ""));
    overlay(doc, doc.countPages() - 1, drawImage((pw - w * s) / 2, (ph - h * s) / 2, w * s, h * s), { XObject: { I: doc.addImage(img) } });
  }
  return save(doc);
};

const toImages = (kind: "jpg" | "png" | "webp"): Op => async ([f], o) => {
  const doc = open(f), k = Number(o.dpi ?? 150) / 72;
  const files: Record<string, Uint8Array> = {};
  for (const i of pages(doc)) files[`page-${String(i + 1).padStart(3, "0")}.${kind}`] = await picture(doc.loadPage(i).toPixmap(m.Matrix.scale(k, k), RGB, false, true), kind);
  const all = Object.values(files);
  return all.length === 1 ? { data: all[0], ext: `.${kind}` } : zip(files);
};
async function picture(pix: m.Pixmap, kind: string): Promise<Uint8Array> {
  if (kind === "jpg") return pix.asJPEG(90).slice();
  const png = pix.asPNG().slice();
  if (kind === "png") return png;
  const bmp = await createImageBitmap(new Blob([png as BlobPart]));
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
  if (blob.type !== "image/webp") throw new UserError("This browser can't make WebP images. Use PDF to PNG, or try Chrome or Firefox.");
  return new Uint8Array(await blob.arrayBuffer());
}

const screenshot: Op = ([f], o) => {
  const doc = open(f), b = o.areas[0] as Box, k = Number(o.dpi ?? 300) / 72;
  const r = rectOf(doc, b).map((v) => v * k);
  const pix = new m.Pixmap(RGB, [Math.floor(r[0]), Math.floor(r[1]), Math.ceil(r[2]), Math.ceil(r[3])], false);
  pix.clear(255);
  const dev = new m.DrawDevice(m.Matrix.identity, pix);
  doc.loadPage(b.page).run(dev, m.Matrix.scale(k, k));
  dev.close();
  return { data: pix.asPNG().slice(), ext: ".png" };
};

const imageObjects = (doc: m.PDFDocument) => {
  const all = [...objects(doc)].filter((x) => x.isStream() && x.get("Subtype").asName() === "Image");
  const masks = new Set(all.flatMap((x) => ["SMask", "Mask"].map((k) => x.get(k)).filter((v) => v.isIndirect()).map((v) => v.asIndirect())));
  return all.filter((x) => !masks.has(x.asIndirect()));
};

const extractImages: Op = ([f]) => {
  const doc = open(f), files: Record<string, Uint8Array> = {};
  let n = 0;
  for (const x of imageObjects(doc)) {
    if (x.get("ImageMask").asBoolean()) continue;
    const name = `image-${String(++n).padStart(3, "0")}`;
    const jpeg = x.get("Filter").asName() === "DCTDecode" && !/CMYK|DeviceN|Separation/.test(x.get("ColorSpace").resolve().toString());
    if (jpeg) files[`${name}.jpg`] = bytes(x.readRawStream());
    else files[`${name}.png`] = doc.loadImage(x).toPixmap().convertToColorSpace(RGB, false).asPNG().slice();
  }
  if (!n) throw new UserError("There are no images inside this PDF. To save pages as pictures, use PDF to JPG.");
  return zip(files);
};

const compress: Op = ([f], o) => {
  const doc = open(f);
  // ponytail: caps pixels per image, not true DPI on the page. Track placement size if results look soft.
  const [max, q] = { low: [2600, 85], medium: [1700, 70], high: [1000, 50] }[o.level as string] ?? [1700, 70];
  for (const x of imageObjects(doc)) {
    if (x.get("ImageMask").asBoolean() || !x.get("Mask").isNull() || x.get("BitsPerComponent").asNumber() === 1) continue;
    try {
      const img = doc.loadImage(x), w = img.getWidth(), h = img.getHeight();
      const k = Math.min(1, max / Math.max(w, h)), nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
      const gray = img.getColorSpace()?.isGray();
      const pix = new m.Pixmap(gray ? m.ColorSpace.DeviceGray : RGB, [0, 0, nw, nh], false);
      pix.clear(255);
      const dev = new m.DrawDevice(m.Matrix.identity, pix);
      const plain = x.get("SMask");
      const mask = plain.isNull() ? null : plain;
      if (mask) x.delete("SMask"); // draw the colours only; the mask goes back on untouched
      dev.fillImage(mask ? doc.loadImage(x) : img, [nw, 0, 0, nh, 0, 0], 1);
      dev.close();
      if (mask) x.put("SMask", mask);
      const jpg = pix.asJPEG(q).slice();
      if (jpg.length >= x.readRawStream().getLength()) continue;
      x.writeRawStream(jpg);
      for (const key of ["DecodeParms", "Decode", "Intent"]) x.delete(key);
      x.put("Filter", "DCTDecode");
      x.put("Width", nw);
      x.put("Height", nh);
      x.put("BitsPerComponent", 8);
      x.put("ColorSpace", gray ? "DeviceGray" : "DeviceRGB");
    } catch { /* leave an image we can't read as it was */ }
  }
  doc.subsetFonts();
  const out = save(doc, "garbage=2,compress,objstms");
  return out.data.length < f.data.length ? out : { data: f.data, ext: ".pdf", note: "This PDF is already as small as this tool can make it, so it wasn't changed." };
};

const repair: Op = ([f]) => save(open(f), "garbage=2,compress");

// --- text and documents ---------------------------------------------------------------------

type Block = { type: string; lines?: { text: string; font: { size: number; weight: string } }[] };
/** Paragraphs and headings, guessed from text size. */
function blocks(doc: m.PDFDocument) {
  const all = pages(doc).map((i) => (JSON.parse(doc.loadPage(i).toStructuredText("").asJSON()).blocks as Block[]).filter((b) => b.lines?.some((l) => l.text.trim())));
  const count = new Map<number, number>();
  for (const l of all.flat().flatMap((b) => b.lines!)) count.set(Math.round(l.font.size), (count.get(Math.round(l.font.size)) ?? 0) + l.text.length);
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
  if (!count.size) throw new UserError("This PDF has no text to extract. If it's a scan, it needs OCR first.");
  return all.map((page) => page.map((b) => {
    const s = b.lines![0].font.size / body;
    return { level: s > 1.7 ? 1 : s > 1.35 ? 2 : s > 1.12 ? 3 : 0, text: b.lines!.map((l) => l.text.trim()).join(" ") };
  }));
}
const toText: Op = ([f]) => {
  const doc = open(f), t = pages(doc).map((i) => text(doc.loadPage(i)).trim());
  if (!t.some(Boolean)) throw new UserError("This PDF has no text to extract. If it's a scan, it needs OCR first.");
  return { data: utf8.encode(t.join("\n\n") + "\n"), ext: ".txt" };
};
const toMd: Op = ([f]) => ({ data: utf8.encode(blocks(open(f)).flat().map((b) => `${"#".repeat(b.level)}${b.level ? " " : ""}${b.text}`).join("\n\n") + "\n"), ext: ".md" });
const toHtml: Op = ([f]) => {
  const body = blocks(open(f)).map((p) => `<section>\n${p.map((b) => (b.level ? `<h${b.level}>${esc(b.text)}</h${b.level}>` : `<p>${esc(b.text)}</p>`)).join("\n")}\n</section>`).join("\n");
  return { data: utf8.encode(`<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${esc(f.name.replace(/\.pdf$/i, ""))}</title>\n</head>\n<body>\n${body}\n</body>\n</html>\n`), ext: ".html" };
};

function htmlPdf(html: string, o: Opts): Out {
  const [w, h] = PAPER[o.page_size] ?? PAPER.a4, margin = 54;
  const doc = m.Document.openDocument(utf8.encode(html), "text/html");
  doc.layout(w - 2 * margin, h - 2 * margin, Number(o.size ?? 11));
  const buf = new m.Buffer(), out = new m.DocumentWriter(buf, "pdf", "");
  for (let i = 0; i < doc.countPages(); i++) {
    doc.loadPage(i).run(out.beginPage([0, 0, w, h]), m.Matrix.translate(margin, margin));
    out.endPage();
  }
  out.close();
  const pdf = open({ name: "document", data: bytes(buf) });
  pdf.subsetFonts(); // a CJK font is 3 MB before this
  return save(pdf);
}
const decodeText = (f: In) => new TextDecoder().decode(f.data);
const htmlDoc = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:sans-serif;line-height:1.5}code,pre{font-family:monospace}pre{white-space:pre-wrap}</style></head><body>${body}</body></html>`;

const textToPdf: Op = ([f], o) => {
  const doc = new m.PDFDocument(), pen = new Pen(doc), [w, h] = PAPER[o.page_size] ?? PAPER.a4, margin = 54;
  const fontSize = Number(o.size ?? 11), step = fontSize * 1.4;
  const lines = pen.wrap(decodeText(f), fontSize, w - 2 * margin), per = Math.floor((h - 2 * margin) / step);
  for (let i = 0; i === 0 || i < lines.length; i += per) {
    doc.insertPage(-1, doc.addPage([0, 0, w, h], 0, {}, ""));
    overlay(doc, doc.countPages() - 1, lines.slice(i, i + per).map((l, n) => pen.write(l, margin, margin + fontSize + n * step, fontSize)).join(""), pen.resources());
  }
  doc.subsetFonts();
  return save(doc);
};
const mdToPdf: Op = async ([f], o) => htmlPdf(htmlDoc(await marked.parse(decodeText(f))), o);
const htmlToPdf: Op = ([f], o) => {
  if (/\.zip$/i.test(f.name)) throw new UserError("Zipped sites need the self-hosted version. Add a single .html file here.");
  const html = decodeText(f);
  return { ...htmlPdf(/charset/i.test(html) ? html : `<meta charset="utf-8">${html}`, o), note: "Simple layout: scripts, web fonts and pictures from other sites are left out." };
};

// --- stamping text on pages -------------------------------------------------------------------

type Stamp = { text: string; at: string }; // at: "bottom-center" and so on
function stamp(f: In, stamps: Stamp[], fontSize: number, start = 1): Out {
  const doc = open(f), pen = new Pen(doc), margin = 10 * MM, total = doc.countPages();
  const file = f.name.replace(/\.[^.]*$/, "");
  for (const i of pages(doc)) {
    const [w, h] = size(doc.loadPage(i));
    const content = stamps.filter((s) => s.text.trim()).map((s) => {
      const vars: Record<string, string> = { n: String(i + start), total: String(total + start - 1), file };
      const t = s.text.replace(/\{(\w+)(?::(\d+))?\}/g, (all, k, pad) => (k in vars ? vars[k].padStart(Math.min(20, Number(pad ?? 0)), "0") : all));
      const [v, hz] = s.at.split("-"), tw = pen.width(t, fontSize);
      return pen.write(t, hz === "left" ? margin : hz === "right" ? w - margin - tw : (w - tw) / 2, v === "top" ? margin + fontSize : h - margin, fontSize);
    }).join("");
    if (content) overlay(doc, i, content, pen.resources());
  }
  doc.subsetFonts();
  return save(doc);
}
const FORMATS: Record<string, string> = { n: "{n}", page_n: "Page {n}", n_of_total: "{n} of {total}", page_n_of_total: "Page {n} of {total}" };
const pageNumbers: Op = ([f], o) => stamp(f, [{ text: FORMATS[o.format] ?? "{n}", at: o.position }], Number(o.size), Number(o.start));

function dateText(iso: string, format: string) {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(+d)) throw new UserError("Pick a date");
  if (format === "iso") return iso;
  if (format === "us") return `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`;
  if (format === "eu") return `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const headerFooter: Op = ([f], o) => {
  const at = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];
  const stamps = at.map((p) => ({ at: p, text: String(o[p] ?? "").replace(/\{date\}/g, dateText(today(), "long")) }));
  if (!stamps.some((s) => s.text.trim())) throw new UserError("Type something for the header or footer");
  return stamp(f, stamps, Number(o.size));
};
const addDate: Op = ([f], o) => stamp(f, [{ text: dateText(String(o.date), o.format), at: o.position }], Number(o.size));
const bates: Op = ([f], o) => stamp(f, [{ text: `${String(o.prefix ?? "").replace(/[{}]/g, "")}{n:${Number(o.digits)}}`, at: o.position }], Number(o.size), Number(o.start));

const watermark: Op = async (files, o) => {
  const f = files.find(isPdf), pic = files.find((x) => !isPdf(x));
  if (!f) throw new UserError("Add one PDF");
  if (o.mode === "image" && !pic) throw new UserError("Add an image to use as the watermark");
  const doc = open(f), pen = new Pen(doc), a = Number(o.opacity) / 100, gs = { G: { Type: "ExtGState", ca: a, CA: a } };
  const img = o.mode === "image" ? new m.Image(await cleanImage(pic!, true)) : null;
  const ref = img && doc.addImage(img), label = String(o.text ?? "").trim();
  if (!img && !label) throw new UserError("Type the watermark text");
  for (const i of pages(doc)) {
    const [w, h] = size(doc.loadPage(i)), angle = Number(o.rotation), rad = (angle * Math.PI) / 180, want = (w * Number(o.size)) / 100;
    if (img && ref) {
      const ih = (want * img.getHeight()) / img.getWidth(), c = Math.cos(rad), s = Math.sin(rad);
      overlay(doc, i, `/G gs ${c} ${-s} ${s} ${c} ${w / 2} ${h / 2} cm\n${drawImage(-want / 2, -ih / 2, want, ih)}`, { XObject: { I: ref }, ExtGState: gs }, true);
    } else {
      const fs = want / pen.width(label, 1), half = want / 2, drop = fs * 0.35;
      const x = w / 2 - half * Math.cos(rad) + drop * Math.sin(rad), y = h / 2 + half * Math.sin(rad) + drop * Math.cos(rad);
      overlay(doc, i, `/G gs ${pen.write(label, x, y, fs, { color: [0.5, 0.5, 0.5], angle })}`, { ...pen.resources(), ExtGState: gs }, true);
    }
  }
  doc.subsetFonts();
  return save(doc);
};

/** Removes only marks the file itself labels as watermarks or stamps, so real content is never touched. */
const removeWatermark: Op = ([f]) => {
  const doc = open(f);
  let removed = 0;
  for (const i of pages(doc)) {
    const page = doc.loadPage(i);
    for (const a of page.getAnnotations()) if (["Watermark", "Stamp"].includes(a.getObject().get("Subtype").asName())) { page.deleteAnnotation(a); removed++; }
    const obj = doc.findPage(i), c = obj.get("Contents");
    const parts = c.isArray() ? Array.from({ length: c.length }, (_, k) => c.get(k)) : c.isNull() ? [] : [c];
    const before = parts.map((p) => latin1(p.readStream().asUint8Array())).join("\n");
    const after = cutWatermarks(before, () => removed++);
    if (after !== before) obj.put("Contents", doc.addStream(fromLatin1(after), {}));
  }
  if (!removed) throw new UserError("No removable watermark was found. This tool removes watermarks added as a separate layer or stamp, not ones that are part of the page or a scanned picture.");
  return { ...save(doc, "garbage=2,compress"), note: `Removed ${removed} watermark${removed === 1 ? "" : "s"}.` };
};
export function cutWatermarks(s: string, onCut: () => void) {
  let out = "", at = 0;
  const start = /\/Artifact\s*<<(?:[^<>]|<[^<>]*>|<<[^<>]*>>)*?\/Subtype\s*\/Watermark\b(?:[^<>]|<[^<>]*>|<<[^<>]*>>)*>>\s*BDC\b/g;
  for (let hit = start.exec(s); hit; hit = start.exec(s)) {
    const ops = /\b(BDC|BMC|EMC)\b/g;
    ops.lastIndex = start.lastIndex;
    let depth = 1, end = -1;
    for (let t = ops.exec(s); t; t = ops.exec(s)) {
      depth += t[1] === "EMC" ? -1 : 1;
      if (!depth) { end = ops.lastIndex; break; }
    }
    if (end < 0) break;
    out += s.slice(at, hit.index);
    at = start.lastIndex = end;
    onCut();
  }
  return out + s.slice(at);
}

// --- page size and layout ------------------------------------------------------------------------

const crop: Op = ([f], o) => {
  const doc = open(f);
  for (const i of pages(doc)) {
    const page = doc.loadPage(i), [w, h] = size(page);
    let r: m.Rect = [o.left * MM, o.top * MM, w - o.right * MM, h - o.bottom * MM];
    if (o.auto) {
      const ink = inkBox(page);
      if (!ink) continue; // a blank page has nothing to trim to
      const pad = Number(o.pad ?? 5) * MM;
      r = [Math.max(0, ink[0] - pad), Math.max(0, ink[1] - pad), Math.min(w, ink[2] + pad), Math.min(h, ink[3] + pad)];
    }
    if (r[2] - r[0] < 36 || r[3] - r[1] < 36) throw new UserError("Margins are larger than the page");
    page.setPageBox("CropBox", r);
  }
  return save(doc);
};
/** The part of the page that isn't white. */
function inkBox(page: m.PDFPage): m.Rect | null {
  const pix = page.toPixmap(m.Matrix.identity, m.ColorSpace.DeviceGray, false, true);
  const px = pix.getPixels(), w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride();
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * stride + x] < 245) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y;
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

const resize: Op = ([f], o) => {
  const doc = open(f), [pw, ph] = PAPER[o.page_size] ?? PAPER.a4;
  impose(doc, pages(doc).map((i) => {
    const [w, h] = size(doc.loadPage(i)), [sw, sh] = w > h ? [ph, pw] : [pw, ph];
    return { w: sw, h: sh, items: [{ page: i, x: 0, y: 0, w: sw, h: sh }] };
  }));
  return save(doc);
};
const margins: Op = ([f], o) => {
  const doc = open(f);
  const [t, r, b, l] = ["top", "right", "bottom", "left"].map((k) => Number(o[k]) * MM);
  impose(doc, pages(doc).map((i) => {
    const [w, h] = size(doc.loadPage(i));
    return { w: w + l + r, h: h + t + b, items: [{ page: i, x: l, y: t, w, h }] };
  }));
  return save(doc);
};
const nUp: Op = ([f], o) => {
  const doc = open(f), per = Number(o.per_sheet), count = doc.countPages();
  const [cols, rows] = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] }[per] ?? [2, 1];
  const [a, b] = PAPER[o.page_size] ?? PAPER.a4, [w, h] = cols > rows ? [b, a] : [a, b];
  const pad = 18, gap = 10, cw = (w - 2 * pad - (cols - 1) * gap) / cols, ch = (h - 2 * pad - (rows - 1) * gap) / rows;
  impose(doc, Array.from({ length: Math.ceil(count / per) }, (_, s) => {
    const items: Placed[] = Array.from({ length: Math.min(per, count - s * per) }, (_, k) => (
      { page: s * per + k, x: pad + (k % cols) * (cw + gap), y: pad + Math.floor(k / cols) * (ch + gap), w: cw, h: ch }));
    return { w, h, items, draw: o.borders ? `0.7 G 0.5 w ${items.map((i) => `${i.x} ${i.y} ${i.w} ${i.h} re S`).join(" ")}` : undefined };
  }));
  return save(doc);
};
const booklet: Op = ([f], o) => {
  const doc = open(f), count = doc.countPages(), n = Math.ceil(count / 4) * 4, [h, w] = PAPER[o.page_size] ?? PAPER.a4;
  const sheets = Array.from({ length: n / 2 }, (_, s) => (s % 2 ? [s, n - 1 - s] : [n - 1 - s, s]));
  impose(doc, sheets.map((pair) => ({
    w, h, items: pair.flatMap((p, k) => (p < count ? [{ page: p, x: (k * w) / 2, y: 0, w: w / 2, h }] : [])),
  })));
  return { ...save(doc), note: "Print double-sided, flipping on the short edge, then fold the stack in half." };
};

// --- marking up ---------------------------------------------------------------------------------

type Mark = Box & { kind: string; text?: string; size?: number; color?: number[]; file?: number; points?: [number, number][] };
const edit: Op = async (files, o) => {
  const doc = open(files[0]), pen = new Pen(doc), pics = new Map<number, { ref: m.PDFObject; ratio: number }>();
  for (const k of (o.marks ?? []) as Mark[]) {
    const r = rectOf(doc, k), page = doc.loadPage(k.page), [w, h] = size(page), color = (k.color ?? [0, 0, 0]) as m.Color;
    if (k.kind === "text") {
      const s = k.size ?? 12;
      const lines = pen.wrap(k.text ?? "", s, Math.max(s, r[2] - r[0] - 4));
      overlay(doc, k.page, lines.map((l, i) => pen.write(l, r[0] + 2, r[1] + 2 + s + i * s * 1.25, s, { color })).join(""), pen.resources());
    } else if (k.kind === "image") {
      if (!pics.has(k.file!)) {
        const img = new m.Image(await cleanImage(files[k.file!], true));
        pics.set(k.file!, { ref: doc.addImage(img), ratio: img.getWidth() / img.getHeight() });
      }
      const { ref, ratio } = pics.get(k.file!)!;
      const iw = Math.min(r[2] - r[0], (r[3] - r[1]) * ratio), ih = iw / ratio;
      overlay(doc, k.page, drawImage(r[0] + (r[2] - r[0] - iw) / 2, r[1] + (r[3] - r[1] - ih) / 2, iw, ih), { XObject: { I: ref } });
    } else if (k.kind === "comment") {
      const a = page.createAnnotation("Text");
      a.setRect([r[0], r[1], r[0] + 20, r[1] + 20]);
      a.setContents(k.text ?? "");
      a.setColor([1, 0.85, 0.2]);
      a.update();
    } else if (k.kind === "draw") {
      const a = page.createAnnotation("Ink");
      a.setInkList([(k.points ?? []).map(([x, y]) => [x * w, y * h] as m.Point)]);
      a.setColor(color);
      a.setBorderWidth(2);
      a.update();
    } else if (k.kind === "box") {
      const a = page.createAnnotation("Square");
      a.setRect(r);
      a.setColor(color);
      a.setBorderWidth(1.5);
      a.update();
    } else {
      const type = ({ highlight: "Highlight", underline: "Underline", strike: "StrikeOut" } as const)[k.kind];
      if (!type) throw new UserError("Unknown kind of mark");
      const quads = lineQuads(page, r);
      const a = page.createAnnotation(type);
      a.setQuadPoints(quads.length ? quads : [[r[0], r[1], r[2], r[1], r[0], r[3], r[2], r[3]]]); // no text here: mark the area itself
      a.setColor(color);
      a.update();
    }
  }
  doc.subsetFonts();
  return save(doc);
};
/** The text inside a box, as one quad per line, so a highlight hugs the words. */
function lineQuads(page: m.PDFPage, r: m.Rect): m.Quad[] {
  const out: m.Quad[] = [];
  let line: m.Quad | null = null;
  page.toStructuredText("").walk({
    beginLine() { line = null; },
    onChar(_c, _o, _f, _s, q) {
      const x = (q[0] + q[6]) / 2, y = (q[1] + q[7]) / 2;
      if (x < r[0] || x > r[2] || y < r[1] || y > r[3]) return;
      if (!line) out.push((line = [...q] as m.Quad));
      else [line[2], line[3], line[6], line[7]] = [q[2], q[3], q[6], q[7]];
    },
  });
  return out;
}
const annotate: Op = (files, o) => edit(files, { marks: (o.notes as Mark[]).map((n) => ({ ...n, kind: "text" })) });
const sign: Op = (files, o) => {
  const pdf = files.find(isPdf), pic = files.find((f) => !isPdf(f));
  if (!pdf || !pic) throw new UserError("Add one PDF and one signature image");
  return edit([pdf, pic], { marks: (o.places as Box[]).map((p) => ({ ...p, kind: "image", file: 1 })) });
};

const fillForm: Op = ([f], o) => {
  const doc = open(f), values = o.values as Record<string, string | boolean>;
  let n = 0;
  for (const i of pages(doc)) for (const w of doc.loadPage(i).getWidgets()) {
    n++;
    const v = values[w.getName()];
    if (v === undefined || w.isReadOnly()) continue;
    if (w.isCheckbox() || w.isRadioButton()) {
      const ap = w.getObject().get("AP", "N"), on: string[] = [];
      if (ap.isDictionary()) ap.forEach((_, k) => { if (k !== "Off") on.push(String(k)); });
      const isOn = w.getObject().get("AS").asName() !== "Off" && !w.getObject().get("AS").isNull();
      if (isOn !== (v === true || on.includes(String(v)))) w.toggle();
    } else if (w.isChoice()) w.setChoiceValue(String(v));
    else if (w.isText()) w.setTextValue(String(v));
    w.update();
  }
  if (!n) throw new UserError("This PDF has no form fields");
  return save(doc);
};
const flatten: Op = ([f], o) => {
  const doc = open(f);
  const any = pages(doc).some((i) => { const p = doc.loadPage(i); return p.getWidgets().length || (o.annots && p.getAnnotations().length); });
  if (!any) throw new UserError("There is nothing to flatten: this PDF has no form fields or comments");
  doc.bake(Boolean(o.annots), true);
  root(doc).delete("AcroForm");
  return save(doc);
};

// --- security ----------------------------------------------------------------------------------

const password = (v: unknown, min = 6) => {
  const s = String(v ?? "");
  if (s.length < min) throw new UserError(`Use a password of ${min} characters or more`);
  if (s.includes(",")) throw new UserError("Passwords can't contain a comma here. Pick a different one."); // the comma separates MuPDF's save options
  if (utf8.encode(s).length > 127) throw new UserError("That password is too long");
  return s;
};
const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
const lock = (doc: m.PDFDocument, user: string, owner: string, permissions = -4) =>
  save(doc, `garbage=2,compress,encrypt=aes-256,user-password=${user},owner-password=${owner},permissions=${permissions}`);

const protect: Op = ([f], o) => { const p = password(o.password); return lock(open(f), p, p); };
const unlock: Op = ([f], o) => save(open(f, String(o.password ?? "")), "garbage=2,compress,encrypt=none");
const changePassword: Op = ([f], o) => { const p = password(o.password); return lock(open(f, String(o.current ?? "")), p, p); };
const restrict: Op = ([f], o) => {
  let p = -4; // every permission on; clear the bits that aren't allowed (PDF 2.0, table 22)
  if (!o.print) p &= ~(4 | 2048);
  if (!o.copy) p &= ~16;
  if (!o.edit) p &= ~(8 | 32 | 256 | 1024);
  return lock(open(f), "", o.password ? password(o.password) : randomKey(), p);
};

const compare: Op = (files) => {
  const doc = open(files[0]), other = open(files[1]), a = doc.countPages(), b = other.countPages(), n = Math.max(a, b);
  const diffs = Array.from({ length: n }, (_, i) => (i < a && i < b ? visualDiff(doc.loadPage(i), other.loadPage(i)) : null));
  append(doc, other);
  const pen = new Pen(doc), gap = 24, head = 36;
  const sheets = diffs.map((d, i) => {
    const pair = [i < a ? i : -1, i < b ? a + i : -1], sizes = pair.filter((p) => p >= 0).map((p) => size(doc.loadPage(p)));
    const w = Math.max(...sizes.map((s) => s[0])), h = Math.max(...sizes.map((s) => s[1]));
    const label = d ? (d.length ? `${Math.max(1, Math.round((d.length / 576) * 100))}% changed` : "no visible change") : "only in one file";
    let draw = pen.write(`Page ${i + 1}: first file (${label})`, gap, 24, 10) + pen.write(`Page ${i + 1}: second file`, 2 * gap + w, 24, 10);
    draw += `0.6 G 0.5 w ${gap} ${head} ${w} ${h} re ${2 * gap + w} ${head} ${w} ${h} re S 0.85 0.1 0.1 RG 1 0.85 0.2 rg /T gs `;
    for (const [x, y] of d ?? []) for (const left of [gap, 2 * gap + w]) draw += `${left + (x * w) / 24} ${head + (y * h) / 24} ${w / 24} ${h / 24} re B `;
    return { w: 2 * w + 3 * gap, h: h + head + gap, items: pair.flatMap((p, k) => (p < 0 ? [] : [{ page: p, x: gap + k * (w + gap), y: head, w, h }])), draw };
  });
  const res = { ...pen.resources(), ExtGState: { T: { ca: 0.25 } } };
  impose(doc, sheets.map((s) => ({ ...s, res })));
  doc.subsetFonts();
  const changed = diffs.filter((d) => !d || d.length).length;
  return { ...save(doc), note: changed ? `${changed} of ${n} page${n === 1 ? "" : "s"} look${changed === 1 ? "s" : ""} different.` : "The pages look the same." };
};
/** Changed cells of a 24 x 24 grid over the page. */
function visualDiff(a: m.PDFPage, b: m.PDFPage): [number, number][] {
  const side = 480, shot = (p: m.PDFPage) => {
    const [w, h] = size(p), pix = new m.Pixmap(m.ColorSpace.DeviceGray, [0, 0, side, side], false);
    pix.clear(255);
    const dev = new m.DrawDevice(m.Matrix.identity, pix);
    p.run(dev, m.Matrix.scale(side / w, side / h));
    dev.close();
    return { px: pix.getPixels().slice(), stride: pix.getStride() };
  };
  const p = shot(a), q = shot(b), cells = new Set<number>();
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
    if (Math.abs(p.px[y * p.stride + x] - q.px[y * q.stride + x]) > 40) cells.add(Math.floor(y / 20) * 24 + Math.floor(x / 20));
  return [...cells].map((c) => [c % 24, Math.floor(c / 24)]);
}

// --- document information -----------------------------------------------------------------------

const INFO = { title: "Title", author: "Author", subject: "Subject", keywords: "Keywords" };
const metadata: Op = ([f], o) => {
  const doc = open(f);
  root(doc).delete("Metadata"); // the XMP copy would keep the old values
  for (const [k, name] of Object.entries(INFO)) doc.setMetaData(`info:${name}`, String(o[k] ?? ""));
  return save(doc);
};
const removeMetadata: Op = ([f]) => {
  const doc = open(f);
  doc.getTrailer().delete("Info");
  for (const x of objects(doc)) if (x.isDictionary() || x.isStream()) for (const k of ["Metadata", "PieceInfo", "LastModified"]) x.delete(k);
  return save(doc, "garbage=2,compress");
};
const attachments: Op = ([f]) => {
  const doc = open(f), files: Record<string, Uint8Array> = {};
  const add = (name: string, spec: m.PDFObject) => {
    const data = doc.getEmbeddedFileContents(spec);
    if (!data) return;
    const safe = (doc.getFilespecParams(spec).filename || name).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^\.+/, "_") || "file"; // eslint-disable-line no-control-regex
    let unique = safe;
    for (let n = 2; unique in files; n++) unique = `${n}-${safe}`;
    files[unique] = bytes(data);
  };
  for (const [k, v] of Object.entries(doc.getEmbeddedFiles())) add(k, v);
  for (const x of objects(doc)) if (x.get("Subtype").asName() === "FileAttachment" && x.get("FS").isDictionary()) add("attachment", x.get("FS"));
  if (!Object.keys(files).length) throw new UserError("There are no files attached to this PDF");
  return zip(files);
};

export const OPS: Record<string, Op> = {
  merge, split, reverse, interleave, remove: plan, extract: plan, organize: plan, rotate: plan, duplicate: plan,
  scan: images, "jpg-to-pdf": images, compress, repair,
  "text-to-pdf": textToPdf, "markdown-to-pdf": mdToPdf, "html-to-pdf": htmlToPdf,
  "pdf-to-jpg": toImages("jpg"), "pdf-to-png": toImages("png"), "pdf-to-webp": toImages("webp"),
  "pdf-to-text": toText, "pdf-to-md": toMd, "pdf-to-html": toHtml, "extract-images": extractImages, screenshot, attachments,
  editor: edit, annotate, sign, "fill-form": fillForm, flatten,
  "page-numbers": pageNumbers, "header-footer": headerFooter, "add-date": addDate, bates, watermark, "remove-watermark": removeWatermark,
  crop, "auto-crop": (f, o) => crop(f, { ...o, auto: true }), resize, margins, "n-up": nUp, booklet,
  protect, unlock, "change-password": changePassword, restrict, redact, compare, metadata, "remove-metadata": removeMetadata,
};
