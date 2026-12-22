import { useEffect, useRef, useState } from "react";
import { run } from "../engine";
import { loadPdf, type PdfPages } from "../pdf";
import type { Viewable } from "./Viewer";

const SHOWN = 24;
const MAX_BYTES = 60 * 1024 * 1024;

/** Runs the tool in the browser as options change and shows the pages it would produce. */
export default function LivePreview({ tool, files, options, onOpen, onError }: {
  tool: string; files: File[]; options: object; onOpen: (v: Viewable) => void; onError: (message: string | null) => void;
}) {
  const [pages, setPages] = useState<PdfPages | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const key = JSON.stringify(options);
  const tooBig = files.reduce((n, f) => n + f.size, 0) > MAX_BYTES;
  const queue = useRef<Promise<unknown>>(Promise.resolve()); // one at a time; stale ones are skipped

  useEffect(() => {
    if (tooBig) return onError(null);
    const ctl = new AbortController(), { signal } = ctl;
    setBusy(true);
    const timer = setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (signal.aborted) return;
        try {
          const r = await run(tool, files, JSON.parse(key));
          if (signal.aborted) return;
          setBlob(r.blob);
          setError(null);
          onError(null);
          await loadPdf(r.blob, (p) => {
            if (signal.aborted) return;
            setPages(p);
            if (p.thumbs[0]) setBusy(false); // swap pictures only once the new ones exist
          }, signal, { size: 340, max: SHOWN });
        } catch (e) {
          if (signal.aborted) return;
          setError((e as Error).message);
          onError((e as Error).message);
          setBusy(false);
        }
      });
    }, 300);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [tool, files, key, tooBig, onError]);

  if (tooBig) return <p className="mb-8 text-sm text-muted">These files are too large for a live preview. You can still preview the result when it's done.</p>;
  return (
    <section aria-label="Live preview" aria-busy={busy} className="mb-8 rounded-md border border-line bg-subtle p-4">
      <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
        <h2 className="font-medium">Preview</h2>
        <p role="status" className="text-muted">
          {busy ? "Updating" : error ? "" : pages && `${pages.count} page${pages.count === 1 ? "" : "s"}${pages.count > SHOWN ? `, first ${SHOWN} shown` : ""}`}
        </p>
      </div>
      {error ? <p role="alert" className="text-sm">{error}</p> : pages ? (
        <ol className={`grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] items-end gap-4 transition-opacity ${busy ? "opacity-50" : ""}`}>
          {pages.thumbs.slice(0, SHOWN).map((t, i) => (
            <li key={i}>
              <button type="button" disabled={!blob} onClick={() => blob && onOpen({ blob, name: "Preview.pdf" })} aria-label={`Open preview, page ${i + 1}`} className="block w-full">
                {t ? <img src={t} alt="" className="mx-auto max-h-60 border border-line bg-white" /> : <span className="block aspect-[3/4] border border-line bg-bg" />}
              </button>
              <p className="mt-1 text-center font-mono text-xs text-muted">{i + 1}</p>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-muted">Preparing the first preview. This can take a few seconds.</p>}
    </section>
  );
}
