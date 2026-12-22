/** An error whose message is safe and useful to show. */
export class UserError extends Error {}

export type Range = [number, number]; // 0-based, inclusive

/** "1-3, 5, 8-end" -> [[0,2],[4,4],[7,n-1]]. Throws UserError. */
export function parseRanges(text: string, count: number): Range[] {
  const num = (s: string) => (s.toLowerCase() === "end" ? count : Number(s));
  return text.split(",").filter((p) => p.trim()).map((part) => {
    const m = /^\s*(\d+|end)\s*(?:[-–]\s*(\d+|end)\s*)?$/i.exec(part);
    if (!m) throw new UserError(`Can't read “${part.trim().slice(0, 20)}”. Use page numbers like 1-3, 5.`);
    const a = num(m[1]), b = m[2] ? num(m[2]) : a;
    if (a < 1 || b > count) throw new UserError(`“${part.trim()}” is outside this PDF. It has ${count} page${count === 1 ? "" : "s"}.`);
    if (a > b) throw new UserError(`“${part.trim()}” is backwards. Put the smaller number first.`);
    return [a - 1, b - 1];
  });
}

export const formatRanges = (r: Range[]) => r.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1}-${b + 1}`)).join(", ");

/** The files a split makes. */
export function splitRanges(o: Record<string, unknown>, count: number): Range[] {
  if (o.mode === "ranges") return parseRanges(String(o.ranges ?? ""), count);
  const step = o.mode === "each" ? 1 : Math.max(1, Math.floor(Number(o.every)) || 1);
  return Array.from({ length: Math.ceil(count / step) }, (_, i) => [i * step, Math.min((i + 1) * step, count) - 1]);
}
