import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import * as m from "mupdf";
import { setSiteFonts } from "../src/engine/fonts";
import { inspect } from "../src/engine/inspect";
import { cutWatermarks, OPS } from "../src/engine/ops";
import { find } from "../src/engine/redact";
import { parseRanges, splitRanges } from "../src/ranges";
import type { In } from "../src/engine/core";

const font = (set: string) => new Uint8Array(readFileSync(new URL(`../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-${set}-400-normal.woff`, import.meta.url)));
setSiteFonts(font("vietnamese"), font("latin"));

type Opts = Record<string, unknown>;
const enc = new TextEncoder();
const f = (data: Uint8Array | m.PDFDocument, name = "doc.pdf"): In => ({ name, data: data instanceof Uint8Array ? data : data.saveToBuffer("garbage=1").asUint8Array().slice() });
function make(texts: string[], { rotate = 0 as m.Rotate, box = [0, 0, 400, 600] as m.Rect } = {}) {
  const doc = new m.PDFDocument();
  const font = doc.addSimpleFont(new m.Font("Helvetica"), "Latin");
  for (const t of texts) doc.insertPage(-1, doc.addPage(box, rotate, doc.addObject({ Font: { F1: font } }), `BT /F1 12 Tf 30 300 Td (${t}) Tj ET`));
  return doc;
}
const read = (data: Uint8Array) => m.Document.openDocument(data, "application/pdf").asPDF()!;
const texts = (d: m.PDFDocument) => Array.from({ length: d.countPages() }, (_, i) => d.loadPage(i).toStructuredText("").asText().trim());
const run = async (tool: string, files: (In | m.PDFDocument)[], o: Opts = {}) => OPS[tool](files.map((x) => (x instanceof m.PDFDocument ? f(x) : x)), o);
const pdf = async (tool: string, files: (In | m.PDFDocument)[], o: Opts = {}) => read((await run(tool, files, o)).data);
const box = (d: m.PDFDocument, i = 0) => d.loadPage(i).getBounds().map(Math.round);
/** Everything in the file, uncompressed, to look for leftovers a viewer wouldn't show. */
const raw = (data: Uint8Array) => Buffer.from(read(data).saveToBuffer("decompress").asUint8Array()).toString("latin1");
const note = (d: m.PDFDocument, page: number, contents: string, rect: m.Rect = [30, 30, 200, 60]) => {
  const a = d.loadPage(page).createAnnotation("FreeText");
  a.setRect(rect); a.setContents(contents); a.update();
};
const png = (w = 40, h = 20, gray = 0) => { const p = new m.Pixmap(m.ColorSpace.DeviceRGB, [0, 0, w, h], false); p.clear(gray); return p.asPNG().slice(); };

test("ranges", () => {
  expect(parseRanges("1-3, 5, 8-end", 9)).toEqual([[0, 2], [4, 4], [7, 8]]);
  for (const bad of ["x", "0-2", "4-12", "3-1", "1--2"]) expect(() => parseRanges(bad, 9)).toThrow();
  expect(splitRanges({ mode: "every", every: 2 }, 5)).toEqual([[0, 1], [2, 3], [4, 4]]);
  expect(splitRanges({ mode: "each" }, 2)).toEqual([[0, 0], [1, 1]]);
});

test("merge keeps comments and form fields, and separates fields with the same name", async () => {
  const form = () => {
    const d = make(["Form"]), w = d.addObject({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: "(name)", V: "(Ada)", Rect: [10, 10, 100, 30] });
    d.findPage(0).put("Annots", [w]);
    d.getTrailer().get("Root").put("AcroForm", { Fields: [w] });
    return d;
  };
  const b = form();
  note(b, 0, "remember");
  const out = await pdf("merge", [form(), make(["Mid"]), b]);
  expect(texts(out)).toEqual(["Form", "Mid", "Form"]);
  expect(out.loadPage(2).getAnnotations().map((a) => a.getContents())).toEqual(["remember"]);
  expect([out.loadPage(0).getWidgets()[0].getName(), out.loadPage(2).getWidgets()[0].getName()]).toEqual(["name", "name_2"]);
});

test("organize: order, blank pages, and copies that rotate on their own", async () => {
  const ref = (page: number, rotate = 0, blank = false, file = 0) => ({ file, page, rotate, blank });
  const out = await pdf("organize", [make(["A", "B"]), make(["C"])], { pages: [ref(0, 0, false, 1), ref(1), ref(1, 90), ref(0, 0, true), ref(0)] });
  expect(texts(out)).toEqual(["C", "B", "B", "", "A"]);
  expect([box(out, 1), box(out, 2)]).toEqual([[0, 0, 400, 600], [0, 0, 600, 400]]);
  const wide = await pdf("rotate", [make(["A"])], { pages: [ref(0)], orientation: "landscape" });
  expect(box(wide)).toEqual([0, 0, 600, 400]);
});

test("split, reverse and interleave", async () => {
  const files = unzipSync((await run("split", [make(["1", "2", "3"])], { mode: "ranges", ranges: "1, 2-end" })).data);
  expect(Object.keys(files)).toEqual(["001-page-1.pdf", "002-pages-2-3.pdf"]);
  expect(texts(read(files["002-pages-2-3.pdf"]))).toEqual(["2", "3"]);
  expect(texts(await pdf("reverse", [make(["1", "2", "3"])]))).toEqual(["3", "2", "1"]);
  expect(texts(await pdf("interleave", [make(["F1", "F2"]), make(["B2", "B1"])], { reverse: true }))).toEqual(["F1", "B1", "F2", "B2"]);
});

for (const rotate of [0, 90, 180, 270] as const) {
  test(`stamps land where they should on pages rotated ${rotate}`, async () => {
    const src = make(["Body"], { rotate, box: [10, 20, 410, 620] });
    const out = await pdf("page-numbers", [src], { position: "bottom-right", format: "page_n_of_total", start: 3, size: 10 });
    const page = out.loadPage(0), [, , w, h] = page.getBounds(), q = page.search("Page 3 of 3", "")[0][0];
    expect(Math.max(q[0], q[2], q[4], q[6])).toBeGreaterThan(w * 0.85);
    expect(Math.min(q[1], q[3], q[5], q[7])).toBeGreaterThan(h * 0.9);
    expect(q[2]).toBeGreaterThan(q[0]); // reads left to right as displayed
    expect(Math.abs(q[1] - q[3])).toBeLessThan(0.01);
    const cut = await pdf("crop", [src], { top: 20, left: 10, right: 0, bottom: 0 });
    const mm = 72 / 25.4;
    expect(box(cut)).toEqual([0, 0, Math.round(w - 10 * mm), Math.round(h - 20 * mm)]);
    const areas = [{ page: 0, x: q[0] / w - 0.01, y: q[1] / h - 0.01, w: 0.5, h: 0.09 }].map((a) => ({ ...a, w: 1 - a.x, h: 1 - a.y }));
    expect(texts(await pdf("redact", [out], { areas }))).toEqual(["Body"]); // the box removes only what it covers
  });
}

test("text in any language, bates, header and date", async () => {
  const at = { size: 10, position: "top-left" };
  expect(texts(await pdf("header-footer", [make(["x"])], { size: 10, "top-left": "Đơn số 文件 {n}/{total} {file}" }))[0]).toContain("Đơn số 文件 1/1 doc");
  expect(texts(await pdf("bates", [make(["x", "y"])], { ...at, prefix: "ACME-", digits: 6, start: 9 })).join()).toMatch(/ACME-000009[\s\S]*ACME-000010/);
  expect(texts(await pdf("add-date", [make(["x"])], { ...at, date: "2026-03-04", format: "long" }))[0]).toContain("4 March 2026");
});

test("watermark can be added, then removed without touching the page", async () => {
  const marked = await run("watermark", [make(["Body"])], { mode: "text", text: "DRAFT", opacity: 30, rotation: 45, size: 50 });
  expect(texts(read(marked.data))[0]).toContain("DRAFT");
  const clean = await run("remove-watermark", [f(marked.data)]);
  expect(texts(read(clean.data))).toEqual(["Body"]);
  await expect(run("remove-watermark", [make(["Body"])])).rejects.toThrow(/No removable watermark/);
  expect(cutWatermarks("a /Artifact <</Subtype /Watermark /BBox [0 0]>> BDC x /P BMC y EMC EMC b /Artifact <</Type/Pagination>> BDC c EMC", () => {})).toBe("a  b /Artifact <</Type/Pagination>> BDC c EMC");
  const pic = await pdf("watermark", [make(["Body"]), f(png(), "logo.png")], { mode: "image", opacity: 30, rotation: 20, size: 50 });
  expect(inspect(f(pic)).colors.length).toBe(1);
});

test("page layout tools keep every page and the right sheet size", async () => {
  const five = () => make(["p1", "p2", "p3", "p4", "p5"]);
  const nup = await pdf("n-up", [five()], { per_sheet: "4", page_size: "a4", borders: true });
  expect(nup.countPages()).toBe(2);
  expect(texts(nup)[0].split(/\s+/)).toEqual(["p1", "p2", "p3", "p4"]);
  const book = await pdf("booklet", [five()], { page_size: "a4" });
  expect(texts(book).map((t) => t.split(/\s+/).join())).toEqual(["p1", "p2", "p3", "p4,p5"]); // 8 slots: [-,1] [2,-] [-,3] [4,5]
  expect(box(book)).toEqual([0, 0, 842, 595]);
  expect(box(await pdf("resize", [make(["x"], { rotate: 90 })], { page_size: "letter" }))).toEqual([0, 0, 792, 612]);
  expect(box(await pdf("margins", [make(["x"])], { top: 25.4, right: 0, bottom: 0, left: 25.4 }))).toEqual([0, 0, 472, 672]);
  const trimmed = box(await pdf("crop", [make(["Trim me"])], { auto: true, pad: 5 }));
  expect(trimmed[2]).toBeLessThan(120);
});

test("saving never mixes up pages that look alike", async () => {
  const names = Array.from({ length: 40 }, (_, i) => `page${100 + i}`);
  const out = await pdf("resize", [make(names)], { page_size: "a4" });
  expect(texts(out)).toEqual(names);
  const stamped = texts(await pdf("bates", [out], { prefix: "N", digits: 6, start: 100, size: 9, position: "top-left" }));
  stamped.forEach((t, i) => expect(t).toContain(`N${String(100 + i).padStart(6, "0")}`));
});

test("documents to PDF and back", async () => {
  const md = await pdf("markdown-to-pdf", [f(enc.encode("# Tiêu đề\n\nHello **world** 文件"), "a.md")], { page_size: "a4" });
  expect(texts(md)[0]).toMatch(/Tiêu đề[\s\S]*Hello world 文件/);
  expect(md.saveToBuffer("").getLength()).toBeLessThan(400_000); // fonts were trimmed
  const txt = await pdf("text-to-pdf", [f(enc.encode("line\n".repeat(200) + "w".repeat(300)), "a.txt")], { page_size: "letter", size: 11 });
  expect(txt.countPages()).toBeGreaterThan(3);
  expect(texts(txt).join("").match(/line/g)).toHaveLength(200);
  expect(Buffer.from((await run("pdf-to-md", [f(md)])).data).toString()).toContain("# Tiêu đề");
  expect(Buffer.from((await run("pdf-to-html", [make(["a <b>"])])).data).toString()).toContain("a &#60;b&#62;");
  await expect(run("pdf-to-text", [make([""])])).rejects.toThrow(/no text/);
});

test("pictures out of a PDF", async () => {
  expect(Object.keys(unzipSync((await run("pdf-to-png", [make(["a", "b"])], { dpi: "72" })).data))).toEqual(["page-001.png", "page-002.png"]);
  const withImage = await run("jpg-to-pdf", [f(png(60, 30), "a.png")], { page_size: "a4", margin: "small" });
  expect(box(read(withImage.data))).toEqual([0, 0, 842, 595]);
  expect(Object.keys(unzipSync((await run("extract-images", [f(withImage.data)])).data))).toEqual(["image-001.png"]);
  const shot = new m.Image((await run("screenshot", [make(["a"])], { areas: [{ page: 0, x: 0, y: 0, w: 0.5, h: 0.5 }], dpi: 144 })).data);
  expect([shot.getWidth(), shot.getHeight()]).toEqual([400, 600]);
});

test("compress shrinks photos and keeps them visible", async () => {
  const pix = new m.Pixmap(m.ColorSpace.DeviceRGB, [0, 0, 1600, 1200], false), px = pix.getPixels();
  for (let i = 0; i < px.length; i++) px[i] = Math.random() * 90; // noise, so it doesn't compress losslessly; dark
  const src = await run("jpg-to-pdf", [f(pix.asPNG().slice(), "p.png")], { page_size: "a4" });
  const out = await run("compress", [f(src.data)], { level: "high" });
  expect(out.data.length).toBeLessThan(src.data.length / 2);
  const shot = read(out.data).loadPage(0).toPixmap(m.Matrix.identity, m.ColorSpace.DeviceGray);
  expect(shot.getPixels()[Math.floor(shot.getHeight() / 2) * shot.getStride() + 200]).toBeLessThan(120);
});

test("editor marks", async () => {
  const at = { page: 0, x: 0.05, y: 0.45, w: 0.6, h: 0.1 };
  const out = await pdf("editor", [make(["Highlight me"]), f(png(), "s.png")], { marks: [
    { ...at, kind: "text", text: "Added ố", size: 14, color: [1, 0, 0] }, { ...at, kind: "highlight", color: [1, 1, 0] }, { ...at, kind: "comment", text: "why?" },
    { ...at, kind: "draw", points: [[0.1, 0.1], [0.5, 0.5]] }, { ...at, kind: "box" }, { ...at, kind: "image", file: 1 },
  ] });
  expect(texts(out)[0]).toContain("Added ố");
  const annots = out.loadPage(0).getAnnotations();
  expect(annots.map((a) => a.getType())).toEqual(["Highlight", "Text", "Ink", "Square"]);
  const q = annots[0].getQuadPoints()[0];
  expect(Math.round(q[0])).toBe(30); // hugs the words, not the dragged box
});

test("fill and flatten a form", async () => {
  const d = make(["Form"]);
  const w = d.addObject({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: "(name)", DA: "(/Helv 12 Tf 0 g)", Rect: [30, 100, 200, 130] });
  const state = () => d.addStream("0 0 10 10 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10] });
  const c = d.addObject({ Type: "Annot", Subtype: "Widget", FT: "Btn", T: "(agree)", AS: "Off", Rect: [30, 200, 50, 220], AP: { N: { Yes: state(), Off: state() } } });
  d.findPage(0).put("Annots", [w, c]);
  d.getTrailer().get("Root").put("AcroForm", { Fields: [w, c], DA: "(/Helv 12 Tf 0 g)" });
  const filled = await run("fill-form", [d], { values: { name: "Ada Lovelace", agree: true } });
  const ws = read(filled.data).loadPage(0).getWidgets();
  expect([ws[0].getValue(), ws[1].getObject().get("AS").asName()]).toEqual(["Ada Lovelace", "Yes"]);
  const flat = await pdf("flatten", [f(filled.data)], { annots: true });
  expect(flat.loadPage(0).getWidgets()).toHaveLength(0);
  expect(texts(flat)[0]).toContain("Ada Lovelace");
});

test("passwords and permissions", async () => {
  const locked = await run("protect", [make(["Secret"])], { password: "correct horse" });
  const d = read(locked.data);
  expect([d.needsPassword(), d.authenticatePassword("wrong"), d.getMetaData("encryption")]).toEqual([true, 0, expect.stringContaining("256-bit AES")]);
  await expect(run("merge", [f(locked.data)])).rejects.toThrow(/Unlock/);
  await expect(run("unlock", [f(locked.data)], { password: "nope" })).rejects.toThrow("Wrong password");
  await expect(run("protect", [make(["x"])], { password: "a,user-password=b" })).rejects.toThrow(/comma/);
  expect(texts(await pdf("unlock", [f(locked.data)], { password: "correct horse" }))).toEqual(["Secret"]);
  const changed = read((await run("change-password", [f(locked.data)], { current: "correct horse", password: "new one 1" })).data);
  expect([changed.authenticatePassword("correct horse"), changed.authenticatePassword("new one 1") > 0]).toEqual([0, true]);
  const limited = read((await run("restrict", [make(["x"])], { print: true, copy: false, edit: false })).data);
  expect([limited.needsPassword(), limited.hasPermission("print"), limited.hasPermission("copy"), limited.hasPermission("edit")]).toEqual([false, true, false, false]);
});

test("compare", async () => {
  const diff = await run("compare", [make(["Same", "Old"]), make(["Same", "New", "Extra"])]);
  expect(diff.note).toBe("2 of 3 pages look different.");
  expect(read(diff.data).countPages()).toBe(3);
});

test("metadata, attachments and inspection", async () => {
  const d = make(["Two words"]);
  d.setMetaData("info:Author", "Grace");
  d.insertEmbeddedFile("a.txt", d.addEmbeddedFile("../evil/a.txt", "text/plain", "hi", new Date(), new Date()));
  const r = inspect(f(d));
  expect([r.info.author, r.pages[0].words, r.attachments.length, r.fonts[0].name]).toEqual(["Grace", 2, 1, "Helvetica"]);
  expect(Object.keys(unzipSync((await run("attachments", [d])).data)).every((n) => !n.includes("/"))).toBe(true);
  expect(inspect(f((await run("metadata", [d], { title: "Tựa", author: "" })).data)).info).toMatchObject({ title: "Tựa", author: "" });
  expect(raw((await run("remove-metadata", [d])).data)).not.toContain("Grace");
});

// --- redaction: a leak here is the worst bug this app can have ---------------------------------

test("redact removes words everywhere, whatever their case", async () => {
  const d = make(["Agent SECRET and secret", "Nothing here", "A Secret again"]);
  expect(find(f(d), ["secret"]).map((h) => h.page)).toEqual([0, 0, 2]);
  const out = await run("redact", [d], { terms: ["secret"] });
  expect(texts(read(out.data)).join(" ")).toMatch(/Agent[\s\S]*and[\s\S]*Nothing here[\s\S]*A[\s\S]*again/);
  expect(raw(out.data)).not.toMatch(/secret/i);
});

test("redact finds more than 500 matches on a page", async () => {
  const d = make(["x"]);
  d.findPage(0).put("Contents", d.addStream(`BT /F1 4 Tf ${Array.from({ length: 700 }, (_, i) => `1 0 0 1 ${10 + (i % 20) * 19} ${590 - Math.floor(i / 20) * 14} Tm (key) Tj`).join("\n")} ET`, {}));
  expect(texts(await pdf("redact", [d], { terms: ["key"] }))).toEqual([""]);
});

test("redact cleans hidden copies", async () => {
  const d = make(["Visible Zebra text"]), r = d.getTrailer().get("Root");
  d.setMetaData("info:Title", "Zebra file");
  note(d, 0, "Zebra in a comment", [30, 30, 300, 60]);
  r.put("Metadata", d.addStream("<x>Zebra</x>", { Type: "Metadata", Subtype: "XML" }));
  r.put("StructTreeRoot", d.addObject({ Type: "StructTreeRoot", K: [d.addObject({ S: "P", ActualText: "(Zebra)" })] }));
  d.outlineIterator().insert({ title: "Zebra chapter", uri: "#page=1", open: true });
  d.insertEmbeddedFile("z.txt", d.addEmbeddedFile("z.txt", "text/plain", "Zebra", new Date(), new Date()));
  d.loadPage(0).createLink([30, 400, 90, 420], "mailto:Zebra@example.com");
  const w = d.addObject({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: "(f)", V: "(Zebra)", DV: "(Zebra)", DA: "(/Helv 12 Tf 0 g)", Rect: [30, 100, 200, 130] });
  d.findPage(0).get("Annots").push(w);
  r.put("AcroForm", { Fields: [w], DA: "(/Helv 12 Tf 0 g)" });
  const old = d.findPage(0).get("Contents");
  d.findPage(0).put("Contents", [old, d.addStream("/Span <</ActualText (Zebra)>> BDC EMC", {})]);
  expect(raw(f(d).data)).toMatch(/Zebra/);
  const out = await run("redact", [d], { terms: ["zebra"] });
  expect(raw(out.data)).not.toMatch(/zebra/i);
  expect(texts(read(out.data))[0]).toMatch(/Visible/);
});

test("redact reaches text in a hidden layer", async () => {
  const d = make(["Shown"]), layer = d.addObject({ Type: "OCG", Name: "(L)" });
  d.getTrailer().get("Root").put("OCProperties", { OCGs: [layer], D: { OFF: [layer] } });
  d.findPage(0).get("Resources").put("Properties", { MC0: layer });
  d.findPage(0).put("Contents", d.addStream("BT /F1 12 Tf 30 300 Td (Shown) Tj ET /OC /MC0 BDC BT /F1 12 Tf 30 200 Td (Classified) Tj ET EMC", {}));
  expect(texts(read(f(d).data))).toEqual(["Shown"]);
  const out = await run("redact", [d], { terms: ["classified"] });
  expect(raw(out.data)).not.toMatch(/classified/i);
});

test("redact erases the pixels of a scan", async () => {
  const scan = await run("jpg-to-pdf", [f(png(400, 400, 200), "scan.png")], { page_size: "fit" });
  const out = await run("redact", [f(scan.data)], { areas: [{ page: 0, x: 0.25, y: 0.25, w: 0.5, h: 0.5 }] });
  const img = new m.Image(unzipSync((await run("extract-images", [f(out.data)])).data)["image-001.png"] ?? Object.values(unzipSync((await run("extract-images", [f(out.data)])).data))[0]);
  const pix = img.toPixmap(), at = (x: number, y: number) => pix.getPixels()[y * pix.getStride() + x * pix.getNumberOfComponents()];
  expect(at(20, 20)).toBeGreaterThan(190);
  expect(at(200, 200)).not.toBe(200);
});

test("redact refuses rather than pretending", async () => {
  await expect(run("redact", [make(["Hello"])], { terms: ["Hello", "Absent"] })).rejects.toThrow(/Not found[\s\S]*Absent/);
  await expect(run("redact", [make(["Hello"])], {})).rejects.toThrow(/Mark an area/);
  const d = make(["x"]); // hyphenated across two lines: either both halves go, or it refuses
  d.findPage(0).put("Contents", d.addStream("BT /F1 12 Tf 30 300 Td (visible word confi-) Tj 0 -14 Td (dential end) Tj ET", {}));
  const leftovers = await run("redact", [d], { terms: ["confidential"] }).then((o) => texts(read(o.data)).join(), () => "refused");
  expect(leftovers).not.toMatch(/confi|dential/);
});
