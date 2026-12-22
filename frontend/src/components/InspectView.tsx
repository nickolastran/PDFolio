import { useEffect, useState, type ReactNode } from "react";
import { inspect } from "../engine";
import type { Report } from "../engine/inspect";
import { formatSize } from "./FileList";

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t border-line pt-5"><h2 className="mb-3 font-medium">{title}</h2>{children}</section>
);
const Counts = ({ items, none }: { items: [string, number][]; none: string }) =>
  items.length ? <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">{items.map(([k, n]) => <li key={k}>{k} <span className="font-mono text-muted">× {n}</span></li>)}</ul> : <p className="text-sm text-muted">{none}</p>;

export default function InspectView({ file }: { file: File }) {
  const [r, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string>();
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    inspect(file).then((x) => live && setReport(x), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [file]);
  if (error) return <p role="alert" className="rounded-md border border-fg p-6">{error}</p>;
  if (!r) return <p role="status" className="rounded-md border border-line p-6 text-muted">Reading the file</p>;

  const total = r.sizes.reduce((n, [, b]) => n + b, 0) || 1;
  const details = Object.entries({ Title: "title", Author: "author", Subject: "subject", Keywords: "keywords", "Made with": "creator", "PDF software": "producer" }).filter(([, k]) => r.info[k]);
  const shown = all ? r.pages : r.pages.slice(0, 20);
  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
        {r.facts.map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
      </dl>
      <Block title="What takes up space">
        <ul className="space-y-2.5 text-sm">
          {r.sizes.map(([k, n]) => (
            <li key={k} className="grid grid-cols-[8rem_1fr_5rem] items-center gap-3">
              <span>{k}</span>
              <span className="h-2 rounded bg-subtle"><span className="block h-full min-w-0.5 rounded bg-fg" style={{ width: `${(n / total) * 100}%` }} /></span>
              <span className="text-right font-mono text-xs text-muted">{formatSize(n)}</span>
            </li>
          ))}
        </ul>
      </Block>
      <Block title="Document details">
        {details.length ? <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[8rem_1fr]">{details.map(([label, k]) => <div key={k} className="contents"><dt className="text-muted">{label}</dt><dd className="break-words">{r.info[k]}</dd></div>)}</dl>
          : <p className="text-sm text-muted">This file has no title, author or other details.</p>}
      </Block>
      <Block title="Pages">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted"><tr>{["Page", "Size", "Paper", "Shape", "Rotated", "Words"].map((h) => <th key={h} scope="col" className="py-1.5 pr-4 font-normal">{h}</th>)}</tr></thead>
            <tbody>{shown.map((p, i) => (
              <tr key={i} className="border-t border-line">{[i + 1, p.size, p.paper, p.shape, p.rotate ? `${p.rotate}°` : "No", p.words].map((v, c) => <td key={c} className="py-1.5 pr-4 whitespace-nowrap">{v}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
        {!all && r.pages.length > 20 && <button type="button" onClick={() => setAll(true)} className="mt-3 text-sm underline underline-offset-2">Show all {r.pages.length} pages</button>}
      </Block>
      <Block title="Fonts">
        {r.fonts.length ? <ul className="grid gap-1.5 text-sm sm:grid-cols-2">{r.fonts.map((f, i) => <li key={i} className="break-words">{f.name} <span className="text-muted">({f.type}, {f.embedded ? "included in the file" : "not included, so it may look different elsewhere"})</span></li>)}</ul> : <p className="text-sm text-muted">No fonts. The pages may be scans.</p>}
      </Block>
      <Block title="Image colors"><Counts items={r.colors} none="No images." /></Block>
      <Block title="Comments and form fields"><Counts items={r.annotations} none="None." /></Block>
      <Block title="Attached files">{r.attachments.length ? <ul className="text-sm">{r.attachments.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="text-sm text-muted">None.</p>}</Block>
    </div>
  );
}
