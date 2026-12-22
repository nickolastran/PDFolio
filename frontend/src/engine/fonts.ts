import { unzlibSync } from "fflate";
import * as m from "mupdf";

/** WOFF is a font whose tables are zipped one by one. MuPDF only reads plain fonts, so unpack it. */
export function unwoff(woff: Uint8Array): Uint8Array {
  const v = new DataView(woff.buffer, woff.byteOffset, woff.byteLength), n = v.getUint16(12);
  const out = new Uint8Array(v.getUint32(16)), o = new DataView(out.buffer);
  const range = 2 ** Math.floor(Math.log2(n)) * 16;
  o.setUint32(0, v.getUint32(4));
  [n, range, Math.log2(range / 16), n * 16 - range].forEach((x, i) => o.setUint16(4 + i * 2, x));
  let at = 12 + n * 16;
  for (let i = 0; i < n; i++) {
    const [tag, from, packed, full, sum] = [0, 4, 8, 12, 16].map((k) => v.getUint32(44 + i * 20 + k));
    const data = woff.subarray(from, from + packed);
    [tag, sum, at, full].forEach((x, k) => o.setUint32(12 + i * 16 + k * 4, x));
    out.set(packed < full ? unzlibSync(data) : data, at);
    at += (full + 3) & ~3;
  }
  return out;
}

/** The site's own font, for Vietnamese, which MuPDF's built-in fonts lack. */
let site: m.Font[] = [];
export function setSiteFonts(vietnamese: Uint8Array, latin: Uint8Array) {
  site = [new m.Font("PlexVietnamese", unwoff(vietnamese)), new m.Font("PlexLatin", unwoff(latin))];
  m.installLoadFontFunction((_name, script) => (/^lat/i.test(script) ? site[0] : null)); // fallback when laying out HTML
}
export const VIETNAMESE = /[ăđĩũơưạ-ỹ]/i;
export const fontsFor = (): { fonts: m.Font[]; normal: number[]; vietnamese: number[] } => {
  const fonts = [new m.Font("Helvetica"), new m.Font("zh-Hans"), ...site];
  const s = site.map((_, i) => i + 2);
  return { fonts, normal: [0, ...s, 1], vietnamese: [...s, 0, 1] }; // keep a word in one typeface
};
