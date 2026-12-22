import { objects, open, pages, PAPER, root, size, text, type In } from "./core";

export type Report = {
  info: Record<string, string>;
  facts: [string, string][];
  sizes: [string, number][]; // bytes by kind, largest first
  pages: { size: string; paper: string; shape: string; rotate: number; words: number }[];
  fonts: { name: string; type: string; embedded: boolean }[];
  colors: [string, number][];
  annotations: [string, number][];
  attachments: string[];
};

const tally = (names: string[]) => [...names.reduce((c, n) => c.set(n, (c.get(n) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
const paperName = (w: number, h: number) => {
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  const hit = Object.entries(PAPER).find(([, [pw, ph]]) => Math.abs(a - pw) < 4 && Math.abs(b - ph) < 4)?.[0];
  return hit ? (hit.startsWith("a") ? hit.toUpperCase() : hit[0].toUpperCase() + hit.slice(1)) : "Custom";
};

export function inspect(f: In): Report {
  const doc = open(f);
  const sizes: Record<string, number> = { Images: 0, Fonts: 0, "Page contents": 0, Other: 0 };
  const fonts = new Map<string, Report["fonts"][number]>();
  const colors: string[] = [], fontFiles = new Set<number>();
  const all = [...objects(doc)];
  for (const o of all) for (const k of ["FontFile", "FontFile2", "FontFile3"]) {
    const v = o.get(k);
    if (v.isIndirect()) fontFiles.add(v.asIndirect());
  }
  for (const o of all) {
    const type = o.get("Type").asName(), sub = o.get("Subtype").asName();
    if (o.isStream()) {
      const n = o.readRawStream().getLength();
      const kind = sub === "Image" ? "Images" : fontFiles.has(o.asIndirect()) ? "Fonts" : sub === "Form" || (!type && !sub) ? "Page contents" : "Other";
      sizes[kind] += n;
      if (sub === "Image" && !o.get("ImageMask").asBoolean()) {
        const cs = o.get("ColorSpace");
        colors.push((cs.isArray() ? cs.get(0).asName() : cs.asName()).replace("Device", "").replace("ICCBased", "ICC profile") || "Other");
      }
    }
    if (type === "Font" && !/^CIDFont/.test(sub)) {
      const at = sub === "Type0" ? ["DescendantFonts", 0, "FontDescriptor"] : ["FontDescriptor"];
      const name = o.get("BaseFont").asName() || "Unnamed";
      fonts.set(name + sub, { name: name.replace(/^[A-Z]{6}\+/, ""), type: sub, embedded: sub === "Type3" || ["FontFile", "FontFile2", "FontFile3"].some((k) => !o.get(...at, k).isNull()) });
    }
  }
  sizes.Other = Math.max(sizes.Other, f.data.length - sizes.Images - sizes.Fonts - sizes["Page contents"]);
  const annotations: string[] = [];
  let characters = 0;
  const list = pages(doc).map((i) => {
    const page = doc.loadPage(i), [w, h] = size(page), t = text(page), r = doc.findPage(i).getInheritable("Rotate");
    annotations.push(...page.getAnnotations().map((a) => a.getType()), ...page.getWidgets().map(() => "Form field"));
    characters += t.replace(/\s/g, "").length;
    const mm = (v: number) => Math.round((v / 72) * 25.4);
    return { size: `${mm(w)} × ${mm(h)} mm`, paper: paperName(w, h), shape: Math.abs(w - h) < 1 ? "Square" : w > h ? "Landscape" : "Portrait", rotate: r.isNumber() ? r.asNumber() : 0, words: words(t) };
  });
  const total = list.reduce((n, p) => n + p.words, 0), v = doc.getVersion();
  const head = new TextDecoder("latin1").decode(f.data.subarray(0, 2048));
  return {
    info: Object.fromEntries(["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate"].map((k) => [k.toLowerCase(), doc.getMetaData(`info:${k}`) ?? ""])),
    facts: [
      ["Pages", String(list.length)],
      ["Words", total.toLocaleString("en")],
      ["Characters (no spaces)", characters.toLocaleString("en")],
      ["Reading time", total ? `About ${Math.max(1, Math.round(total / 230))} min` : "No text found"],
      ["PDF version", `${Math.floor(v / 10)}.${v % 10}`],
      ["Encryption", doc.getMetaData("encryption") || "None"],
      ["Tagged for screen readers", root(doc).get("MarkInfo", "Marked").asBoolean() ? "Yes" : "No"],
      ["Fast web view", /\/Linearized\b/.test(head) ? "Yes" : "No"],
    ],
    sizes: Object.entries(sizes).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]),
    pages: list,
    fonts: [...fonts.values()],
    colors: tally(colors),
    annotations: tally(annotations),
    attachments: Object.keys(doc.getEmbeddedFiles()),
  };
}

/** Counts words in any language; scripts without spaces are split with the browser's own dictionary. */
function words(t: string) {
  let n = 0;
  for (const s of new Intl.Segmenter(undefined, { granularity: "word" }).segment(t)) if (s.isWordLike) n++;
  return n;
}
