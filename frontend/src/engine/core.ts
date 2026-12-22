// Shared helpers for the in-browser PDF tools. Everything here works in "display" coordinates:
// points, origin at the top left of the page as the reader sees it (rotation and crop applied).
import * as m from "mupdf";
import { UserError } from "../ranges";
import { fontsFor, VIETNAMESE } from "./fonts";

export type In = { name: string; data: Uint8Array };
export type Out = { data: Uint8Array; ext: string; note?: string };
export type Opts = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Doc = m.PDFDocument;
type Obj = m.PDFObject;

export { UserError };

export const MM = 72 / 25.4;
export const PAPER: Record<string, [number, number]> = {
  a3: [842, 1191], a4: [595, 842], a5: [420, 595], letter: [612, 792], legal: [612, 1008],
};

export const isPdf = (f: In) => /\.pdf$/i.test(f.name) || latin1(f.data.subarray(0, 1024)).includes("%PDF-");

export function open(f: In, password?: string): Doc {
  let doc: Doc | null = null;
  try {
    doc = m.Document.openDocument(f.data, "application/pdf").asPDF();
  } catch { /* reported below */ }
  if (!doc) throw new UserError(`“${f.name}” isn't a PDF this tool can read. Try Repair PDF first.`);
  if (doc.needsPassword()) {
    if (password === undefined) throw new UserError(`“${f.name}” has a password. Use Unlock PDF first.`);
    if (!doc.authenticatePassword(password)) throw new UserError("Wrong password");
  }
  if (!doc.countPages()) throw new UserError(`“${f.name}” has no pages`);
  return doc;
}

export const bytes = (b: m.Buffer) => b.asUint8Array().slice(); // copy: the original lives in wasm memory
// Never use garbage=3 or 4: MuPDF 1.28 then merges different streams of equal length, which blanks pages.
export function save(doc: Doc, options = "garbage=2,compress"): Out {
  return { data: bytes(doc.saveToBuffer(options)), ext: ".pdf" };
}
export const root = (doc: Doc) => doc.getTrailer().get("Root");
export const pages = (doc: Doc) => Array.from({ length: doc.countPages() }, (_, i) => i);
export const size = (page: m.PDFPage): [number, number] => {
  const [x0, y0, x1, y1] = page.getBounds();
  return [x1 - x0, y1 - y0];
};
export const text = (page: m.Page) => page.toStructuredText("").asText();

export function latin1(b: Uint8Array) {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}
export const fromLatin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Every live object in the file. */
export function* objects(doc: Doc): Generator<Obj> {
  for (let i = 1; i < doc.countObjects(); i++) {
    const o = doc.newIndirect(i);
    try {
      if (!o.isNull()) yield o;
    } catch { /* damaged object */ }
  }
}

// --- combining and rearranging --------------------------------------------------------

const array = (o: Obj): Obj[] => (o.isArray() ? Array.from({ length: o.length }, (_, i) => o.get(i)) : []);

/** Add all of src's pages to the end of dest. MuPDF's graftPage leaves annotations and form fields behind, so carry them over. */
export function append(dest: Doc, src: Doc) {
  const at = dest.countPages();
  const map = dest.newGraftMap();
  const annots = pages(src).map((i) => array(src.findPage(i).get("Annots")).filter((a) => {
    // A reference to a page would drag the whole source file along, so cut those.
    a.delete("P");
    a.delete("Popup");
    const type = a.get("Subtype").asName();
    return type !== "Popup" && !(type === "Link" && (!a.get("Dest").isNull() || a.get("A", "S").asName() === "GoTo"));
  }));
  const fields = array(root(src).get("AcroForm", "Fields"));
  if (fields.length) {
    let form = root(dest).get("AcroForm");
    if (!form.isDictionary()) {
      form = dest.addObject({ Fields: [] });
      root(dest).put("AcroForm", form);
    }
    for (const k of ["DR", "DA", "NeedAppearances"]) {
      const v = root(src).get("AcroForm", k);
      if (form.get(k).isNull() && !v.isNull()) form.put(k, map.graftObject(v));
    }
    if (!form.get("Fields").isArray()) form.put("Fields", dest.newArray());
    const taken = new Set(array(form.get("Fields")).map((f) => f.get("T").asString()));
    for (const f of fields) {
      const name = f.get("T").asString();
      let unique = name;
      for (let n = 2; taken.has(unique); n++) unique = `${name}_${n}`; // same name would mean same value
      if (unique !== name) f.put("T", src.newString(unique));
      taken.add(unique);
      form.get("Fields").push(map.graftObject(f));
    }
  }
  annots.forEach((list, i) => {
    map.graftPage(-1, src, i);
    if (!list.length) return;
    const page = dest.findPage(at + i);
    page.put("Annots", dest.newArray());
    for (const a of list) {
      const copy = map.graftObject(a);
      copy.put("P", page);
      page.get("Annots").push(copy);
    }
  });
}

/** Keep these pages, in this order. Repeats become independent copies; -1 makes a blank page. */
export function arrange(doc: Doc, order: number[]) {
  const seen = new Set<number>();
  let last: m.Rect = [0, 0, ...PAPER.a4];
  const list = order.map((i) => {
    if (i < 0) {
      doc.insertPage(-1, doc.addPage(last, 0, {}, ""));
      return doc.countPages() - 1;
    }
    if (i >= doc.countPages()) throw new UserError("Page selection doesn't match the file");
    last = [0, 0, ...size(doc.loadPage(i))];
    if (!seen.has(i)) {
      seen.add(i);
      return i;
    }
    const from = doc.findPage(i), to = doc.newDictionary();
    from.forEach((v, k) => { if (k !== "Parent" && k !== "Annots") to.put(k, v); });
    for (const k of ["Resources", "MediaBox", "CropBox", "Rotate"]) {
      const v = from.getInheritable(k);
      if (!v.isNull()) to.put(k, v);
    }
    const copies = array(from.get("Annots")).filter((a) => !["Widget", "Popup"].includes(a.get("Subtype").asName())).map((a) => {
      const c = doc.newDictionary();
      a.forEach((v, k) => { if (k !== "P" && k !== "Popup") c.put(k, v); });
      return doc.addObject(c);
    });
    if (copies.length) to.put("Annots", copies);
    doc.insertPage(-1, doc.addObject(to));
    return doc.countPages() - 1;
  });
  doc.rearrangePages(list);
}

export function turn(doc: Doc, page: number, by: number) {
  const o = doc.findPage(page);
  const now = o.getInheritable("Rotate");
  o.put("Rotate", ((((now.isNumber() ? now.asNumber() : 0) + by) % 360) + 360) % 360);
}

// --- drawing ----------------------------------------------------------------------------

export type Resources = { Font?: Record<string, Obj>; XObject?: Record<string, Obj>; ExtGState?: Record<string, unknown> };
const nums = (...n: number[]) => n.map((v) => +v.toFixed(4)).join(" ");

/** Draw on top of a page, in display coordinates (y grows downward). */
export function overlay(doc: Doc, i: number, content: string, res: Resources, watermark = false) {
  const page = doc.findPage(i);
  const toPdf = m.Matrix.invert(doc.loadPage(i).getTransform());
  const form = doc.addStream(`q ${nums(...toPdf)} cm\n${content}\nQ`, {
    Type: "XObject", Subtype: "Form", BBox: [-32000, -32000, 32000, 32000], Resources: res,
  });
  let all = page.getInheritable("Resources");
  if (!all.isDictionary()) {
    all = doc.newDictionary();
    page.put("Resources", all);
    all = page.get("Resources");
  }
  if (!all.get("XObject").isDictionary()) all.put("XObject", {});
  let n = 0;
  while (!all.get("XObject", `Pf${n}`).isNull()) n++;
  all.get("XObject").put(`Pf${n}`, form);
  const draw = watermark ? `/Artifact <</Type/Pagination/Subtype/Watermark>> BDC /Pf${n} Do EMC` : `/Pf${n} Do`;
  const old = page.get("Contents");
  // The page may leave the graphics state changed, so isolate it before drawing.
  page.put("Contents", [doc.addStream("q\n", {}), ...(old.isArray() ? array(old) : old.isNull() ? [] : [old]), doc.addStream(`\nQ ${draw}\n`, {})]);
}

/** Writes text with an embedded font, falling back to ones that cover Vietnamese and CJK. */
export class Pen {
  private set = fontsFor();
  private refs: (Obj | undefined)[] = [];
  private doc: Doc;
  constructor(doc: Doc) { this.doc = doc; }

  private glyphs(s: string) {
    const order = VIETNAMESE.test(s) ? this.set.vietnamese : this.set.normal;
    return Array.from(s.normalize("NFC"), (c) => {
      for (const f of order) {
        const font = this.set.fonts[f];
        const g = font.encodeCharacter(c.codePointAt(0)!);
        if (g) return { f, g, w: font.advanceGlyph(g) };
      }
      throw new UserError(`The character “${c}” can't be written into a PDF here. Remove it and try again.`);
    });
  }
  width(s: string, fontSize: number) {
    return this.glyphs(s).reduce((w, g) => w + g.w, 0) * fontSize;
  }
  /** Baseline starts at x, y; angle is counter-clockwise degrees as seen. */
  write(s: string, x: number, y: number, fontSize: number, { color = [0, 0, 0], angle = 0 }: { color?: number[]; angle?: number } = {}) {
    const a = (angle * Math.PI) / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    let out = `BT ${nums(...color)} rg ${nums(cos, -sin, -sin, -cos, x, y)} Tm\n`;
    let font = -1;
    for (const { f, g } of this.glyphs(s)) {
      if (f !== font) {
        this.refs[f] ??= this.doc.addFont(this.set.fonts[f]);
        out += `/F${f} ${nums(fontSize)} Tf `;
        font = f;
      }
      out += `<${g.toString(16).padStart(4, "0")}> Tj `;
    }
    return `${out}ET\n`;
  }
  /** Break into lines that fit the width; a word longer than a line is broken anywhere. */
  wrap(s: string, fontSize: number, max: number) {
    const lines: string[] = [];
    for (const para of s.replace(/\r/g, "").replace(/\t/g, "    ").split("\n")) {
      let line = "";
      for (const word of para.split(/(?<=\s)/)) {
        if (line && this.width((line + word).trimEnd(), fontSize) > max) {
          lines.push(line.trimEnd());
          line = "";
        }
        for (const c of word) {
          if (line && this.width((line + c).trimEnd(), fontSize) > max) {
            lines.push(line);
            line = "";
          }
          line += c;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }
  resources(): Resources {
    return { Font: Object.fromEntries(this.refs.flatMap((r, i) => (r ? [[`F${i}`, r]] : []))) };
  }
}

// --- putting pages onto new sheets ---------------------------------------------------------

export type Placed = { page: number; x: number; y: number; w: number; h: number };

/** Replace the document's pages with new sheets that show the old pages, scaled to fit and centred in each box. */
export function impose(doc: Doc, sheets: { w: number; h: number; items: Placed[]; draw?: string; res?: Resources }[]) {
  doc.bake(true, true); // annotations and form fields don't move with the page, so make them part of it
  const count = doc.countPages();
  const forms = pages(doc).map((i) => {
    const page = doc.loadPage(i), obj = doc.findPage(i);
    const contents = obj.get("Contents");
    const parts = (contents.isArray() ? array(contents) : contents.isNull() ? [] : [contents]).map((c) => latin1(c.readStream().asUint8Array()));
    const [w, h] = size(page);
    const t = page.getTransform();
    const res = obj.getInheritable("Resources");
    const form = doc.addStream(fromLatin1(parts.join("\n")), {
      Type: "XObject", Subtype: "Form", BBox: m.Rect.transform([0, 0, w, h], m.Matrix.invert(t)), Resources: res.isNull() ? {} : res,
    });
    return { form, w, h, t };
  });
  for (const s of sheets) {
    let content = "";
    const used: Record<string, Obj> = {};
    for (const it of s.items) {
      const p = forms[it.page];
      const k = Math.min(it.w / p.w, it.h / p.h);
      const x = it.x + (it.w - p.w * k) / 2, y = it.y + (it.h - p.h * k) / 2;
      content += `q ${nums(...m.Matrix.concat(p.t, [k, 0, 0, -k, x, s.h - y]))} cm /P${it.page} Do Q\n`;
      used[`P${it.page}`] = p.form;
    }
    if (s.draw) content += `q 1 0 0 -1 0 ${nums(s.h)} cm\n${s.draw}\nQ`;
    doc.insertPage(-1, doc.addPage([0, 0, s.w, s.h], 0, doc.addObject({ XObject: used, ...s.res }), content));
  }
  doc.rearrangePages(sheets.map((_, i) => count + i));
  root(doc).delete("Outlines"); // bookmarks pointed at the old pages
  root(doc).delete("StructTreeRoot");
}
