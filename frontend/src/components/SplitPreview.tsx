import { Scissors } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { loadPdf, MAX_THUMBS, type PdfPages } from "../pdf";
import { formatRanges, splitRanges, type Range } from "../ranges";
import type { Values } from "./OptionFields";

const HUES = ["#3e63dd", "#f76b15", "#12a594", "#d6409f", "#8e4ec6", "#ad7f00"];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const pagesLabel = ([a, b]: Range) => (a === b ? `page ${a + 1}` : `pages ${a + 1}–${b + 1}`);

/** The whole PDF, grouped into the files a split will make. onReady(false) while the options can't work. */
export default function SplitPreview({ file, values, onChange, onReady }: { file: File; values: Values; onChange: (v: Values) => void; onReady: (ok: boolean) => void }) {
  const [pdf, setPdf] = useState<PdfPages | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    loadPdf(file, (p) => !ctl.signal.aborted && setPdf(p), ctl.signal);
    return () => ctl.abort();
  }, [file]);

  const count = pdf?.count ?? 0;
  const { ranges, error } = useMemo(() => {
    try {
      return { ranges: count ? splitRanges(values, count) : [], error: undefined };
    } catch (e) {
      return { ranges: [], error: (e as Error).message };
    }
  }, [values, count]);
  const ready = count > 0 && !error && ranges.length > 0;
  useEffect(() => onReady(ready), [ready, onReady]);

  if (pdf?.error) return <p role="alert" className="mb-8 rounded-md border border-fg p-6">{pdf.error}</p>;
  if (!pdf) return <p role="status" className="mb-8 rounded-md border border-line p-6 text-muted">Reading pages</p>;

  const groups = (p: number) => ranges.flatMap(([a, b], i) => (p >= a && p <= b ? [i] : []));
  const cutAfter = (p: number) => ranges.some(([, b]) => b === p) || ranges.some(([a]) => a === p + 1);
  const left = Array.from({ length: count }, (_, p) => p).filter((p) => !groups(p).length);

  /** Cut or rejoin between page p and the next one, keeping every other cut. */
  function toggle(p: number) {
    const cuts = Array.from({ length: count - 1 }, (_, i) => i).filter((i) => (i === p ? !cutAfter(i) : cutAfter(i)));
    const starts = [0, ...cuts.map((c) => c + 1)];
    onChange({ ...values, mode: "ranges", ranges: formatRanges(starts.map((s, i) => [s, (starts[i + 1] ?? count) - 1])) });
  }

  return (
    <section aria-label="Split preview" className="mb-8">
      <p role="status" className="mb-3 text-sm">
        {error ? <span className="font-medium">{error}</span>
          : ranges.length ? <><span className="font-medium">You'll get {plural(ranges.length, "file")}.</span>{left.length > 0 && <span className="text-muted"> {plural(left.length, "faded page")} won't be in any file.</span>}</>
          : <span className="text-muted">Click the scissors between two pages to cut there, or type ranges in the options.</span>}
      </p>
      {count > MAX_THUMBS && <p className="mb-3 text-sm text-muted">Pictures are shown for the first {MAX_THUMBS} pages.</p>}
      <ol className="flex flex-wrap gap-y-5" aria-label="Pages">
        {pdf.thumbs.map((thumb, p) => {
          const mine = groups(p), g = mine[0], hue = g === undefined ? undefined : HUES[g % HUES.length];
          const first = g !== undefined && ranges[g][0] === p;
          return (
            <Fragment key={p}>
              <li className={`w-28 ${ranges.length && g === undefined ? "opacity-35" : ""}`}>
                <p className="h-5 truncate text-xs font-medium" style={{ color: hue }}>
                  {first && `File ${g + 1}`}{mine.length > 1 && ` (also in ${mine.slice(1).map((i) => i + 1).join(", ")})`}
                </p>
                <div className="flex aspect-[3/4] items-center justify-center border-t-4 p-1.5"
                  style={hue ? { borderColor: hue, background: `color-mix(in srgb, ${hue} 12%, transparent)` } : { borderColor: "var(--line)", background: "var(--subtle)" }}>
                  {thumb ? <img src={thumb} alt="" className="max-h-full max-w-full border border-line bg-white" /> : <span className="font-mono text-xs text-muted">{p + 1}</span>}
                </div>
                <p className="mt-1 text-center font-mono text-xs">
                  <span className="sr-only">Page </span>{p + 1}<span className="sr-only">{g === undefined ? ", not in any file" : `, in file ${g + 1}`}</span>
                </p>
              </li>
              {p < count - 1 && (
                <li className="flex w-7 items-center justify-center">
                  <button type="button" aria-pressed={cutAfter(p)} onClick={() => toggle(p)} title={cutAfter(p) ? "Join these pages" : "Cut here"}
                    aria-label={`Cut between page ${p + 1} and page ${p + 2}`}
                    className={`rounded-full p-1.5 ${cutAfter(p) ? "bg-fg text-bg" : "text-muted hover:bg-subtle hover:text-fg"}`}>
                    <Scissors size={14} aria-hidden />
                  </button>
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
      {ranges.length > 0 && ranges.length <= 30 && (
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm" aria-label="Files you'll get">
          {ranges.map((r, i) => (
            <li key={i} className="flex items-center gap-2">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: HUES[i % HUES.length] }} />File {i + 1}: {pagesLabel(r)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
