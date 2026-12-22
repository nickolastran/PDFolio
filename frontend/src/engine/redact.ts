// Secure redaction. Black boxes alone hide nothing: this deletes the text, pixels and drawings underneath,
// removes the other places a PDF keeps copies of its text, then re-opens the saved file to prove it worked.
// Anything that can't be proven throws, so a bad result is never handed over.
import * as m from "mupdf";
import { fromLatin1, latin1, objects, open, pages, root, save, size, text, UserError, type In, type Opts, type Out } from "./core";

export type Hit = { term: string; page: number; x: number; y: number; w: number; h: number };
type Box = { page: number; x: number; y: number; w: number; h: number };

const box = (q: m.Quad): m.Rect => [
  Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7]),
];
const meets = (a: m.Rect, b: m.Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
// MuPDF searches case-sensitively unless told otherwise.
const search = (page: m.Page, term: string) => page.search(term, "ignore-case").flat().map(box);
const plain = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
/** Also catches words hyphenated across lines. */
const mentions = (s: string, terms: string[]) => {
  const forms = [plain(s), plain(s.replace(/[-\u00ad]\s*\n\s*/g, ""))];
  return terms.find((t) => forms.some((f) => f.includes(plain(t))));
};
export const cleanTerms = (terms: unknown) => [...new Set((Array.isArray(terms) ? terms : []).map((t) => String(t).trim()).filter(Boolean))];

/** Where the words are, as fractions of each page, for the on-screen preview. */
export function find(f: In, terms: string[]): Hit[] {
  const doc = open(f);
  return pages(doc).flatMap((i) => {
    const page = doc.loadPage(i), [w, h] = size(page);
    return cleanTerms(terms).flatMap((term) => search(page, term).map((r) => (
      { term, page: i, x: r[0] / w, y: r[1] / h, w: (r[2] - r[0]) / w, h: (r[3] - r[1]) / h })));
  });
}

export function redact([f]: In[], o: Opts): Out {
  const terms = cleanTerms(o.terms), areas = (o.areas ?? []) as Box[];
  if (!terms.length && !areas.length) throw new UserError("Mark an area or list a word to remove");
  const doc = open(f);
  // Text in a hidden layer is skipped by search, so show every layer while redacting.
  const layers = root(doc).get("OCProperties");
  root(doc).delete("OCProperties");
  doc.bake(true, true); // comments, stamps and form fields become page content, so they get redacted too
  root(doc).delete("AcroForm");

  const found = new Set<string>();
  const rects = new Map<number, m.Rect[]>();
  for (const a of areas) {
    if (!(a.page < doc.countPages())) throw new UserError("A selected area is on a page that doesn't exist");
    const [w, h] = size(doc.loadPage(a.page));
    rects.set(a.page, [...(rects.get(a.page) ?? []), [a.x * w, a.y * h, (a.x + a.w) * w, (a.y + a.h) * h]]);
  }
  for (const i of pages(doc)) {
    let marks = rects.get(i) ?? [];
    for (let pass = 0; ; pass++) { // MuPDF returns at most 500 matches at a time
      const page = doc.loadPage(i);
      for (const t of terms) {
        const hits = search(page, t);
        if (hits.length) found.add(t);
        marks = [...marks, ...hits];
      }
      for (const link of page.getLinks()) {
        const hit = mentions(decode(link.getURI()), terms);
        if (hit) found.add(hit);
        if (hit || marks.some((r) => meets(r, link.getBounds()))) page.deleteLink(link);
      }
      if (!marks.length) break;
      if (pass > 100) throw new UserError("Redaction could not be completed, so the file was not saved");
      for (const r of marks) page.createAnnotation("Redact").setRect(r);
      page.applyRedactions(true, m.PDFPage.REDACT_IMAGE_PIXELS, m.PDFPage.REDACT_LINE_ART_REMOVE_IF_TOUCHED, m.PDFPage.REDACT_TEXT_REMOVE);
      marks = [];
    }
  }
  const missing = terms.filter((t) => !found.has(t));
  if (missing.length) throw new UserError(notFound(missing));

  if (!layers.isNull()) root(doc).put("OCProperties", layers);
  scrub(doc, terms);
  const out = save(doc, "garbage=2,compress");
  verify(out, terms, rects);
  return out;
}

export const notFound = (missing: string[]) =>
  `Not found in this PDF: ${missing.map((t) => `“${t}”`).join(", ")}. Nothing was saved. If the page is a scan, its words are part of a picture, so draw a box over them instead.`;

const decode = (uri: string) => {
  try { return decodeURIComponent(uri); } catch { return uri; }
};

/** Copies of the text that live outside the page: metadata, bookmarks, screen-reader text, attachments, scripts. */
function scrub(doc: m.PDFDocument, terms: string[]) {
  doc.getTrailer().delete("Info");
  for (const k of ["Metadata", "Outlines", "StructTreeRoot", "MarkInfo", "OpenAction", "AA", "PieceInfo", "Threads", "Collection", "AF"]) root(doc).delete(k);
  for (const k of ["EmbeddedFiles", "JavaScript"]) root(doc).get("Names").isDictionary() && root(doc).get("Names").delete(k);
  const clean = (o: m.PDFObject) => {
    const visit = (v: m.PDFObject, k: number | string) => {
      if (v.isString()) {
        if (mentions(v.asString(), terms)) o.put(k, doc.newString(""));
      } else if ((v.isArray() || v.isDictionary()) && !v.isIndirect()) clean(v);
    };
    if (o.isDictionary()) for (const k of ["Metadata", "PieceInfo", "Thumb", "ActualText", "Alt", "E", "AA", "AF"]) o.delete(k);
    if (o.isDictionary() || o.isArray()) o.forEach(visit);
  };
  for (const o of objects(doc)) {
    clean(o);
    // Replacement text for screen readers can also sit inside the drawing commands themselves.
    if (!isContent(o)) continue;
    const before = latin1(o.readStream().asUint8Array());
    const after = before.replace(/\/(ActualText|Alt|E)\s*(\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>)/g, "");
    if (after !== before) o.writeStream(fromLatin1(after));
  }
}

const isContent = (o: m.PDFObject) => {
  if (!o.isStream()) return false;
  const type = o.get("Subtype").asName();
  if (type === "Form") return true;
  // Page contents carry no type at all; images, fonts and tables do, or have telltale keys.
  return !type && o.get("Type").isNull() && ["FunctionType", "Length1", "N", "ShadingType", "PatternType"].every((k) => o.get(k).isNull());
};

function verify(out: Out, terms: string[], rects: Map<number, m.Rect[]>) {
  const fail = (where: string) => new UserError(`Some of the text ${where} could not be removed, so the file was not saved. Draw a box over it and try again.`);
  const doc = open({ name: "result.pdf", data: out.data });
  root(doc).delete("OCProperties"); // look inside hidden layers too
  for (const i of pages(doc)) {
    const page = doc.loadPage(i);
    if (page.getAnnotations().length || mentions(text(page), terms) || terms.some((t) => search(page, t).length)) throw fail(`on page ${i + 1}`);
    const areas = rects.get(i) ?? [];
    if (areas.length) page.toStructuredText("").walk({
      onChar(c, _o, _f, _s, quad) {
        const [x0, y0, x1, y1] = box(quad), x = (x0 + x1) / 2, y = (y0 + y1) / 2;
        if (c.trim() && areas.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3])) throw fail(`on page ${i + 1}`);
      },
    });
  }
  const strings = (o: m.PDFObject) => {
    if (o.isDictionary() || o.isArray()) o.forEach((v) => {
      if (v.isString() ? mentions(v.asString(), terms) : false) throw fail("in the file's hidden data");
      if ((v.isArray() || v.isDictionary()) && !v.isIndirect()) strings(v);
    });
  };
  for (const o of objects(doc)) strings(o);
}
