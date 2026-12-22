import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPdf, renderPage } from "../pdf";

export default function Presenter({ file }: { file: File }) {
  const stage = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(0);
  const [on, setOn] = useState(false);
  const [url, setUrl] = useState("");

  useEffect(() => {
    let close = () => {}, live = true;
    openPdf(file).then((r) => {
      if (!live) return r.close();
      close = r.close;
      if (r.doc) setDoc(r.doc);
      else setError(r.error);
    });
    return () => { live = false; close(); };
  }, [file]);
  useEffect(() => {
    if (!doc) return;
    let live = true;
    renderPage(doc, page, 2200).then((r) => (live ? setUrl(r.url) : URL.revokeObjectURL(r.url)));
    return () => { live = false; };
  }, [doc, page]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const last = (doc?.numPages ?? 1) - 1;
  const go = useCallback((to: number) => setPage(Math.min(last, Math.max(0, to))), [last]);
  const stop = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    setOn(false);
  }, []);
  useEffect(() => {
    if (!on) return;
    stage.current?.focus();
    // Without full screen (iPhone, some embeds) the slides still fill the window.
    stage.current?.requestFullscreen?.().catch(() => {});
    const left = () => !document.fullscreenElement && setOn(false);
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, [on]);
  function key(e: React.KeyboardEvent) {
    const to = { ArrowRight: page + 1, ArrowDown: page + 1, PageDown: page + 1, " ": page + 1, ArrowLeft: page - 1, ArrowUp: page - 1, PageUp: page - 1, Home: 0, End: last }[e.key];
    if (e.key === "Escape") stop();
    if (to === undefined || (e.key === " " && e.target !== e.currentTarget)) return;
    e.preventDefault();
    go(to);
  }

  if (error) return <p role="alert" className="rounded-md border border-fg p-6">{error}</p>;
  if (!doc) return <p role="status" className="rounded-md border border-line p-6 text-muted">Reading pages</p>;
  const button = "rounded p-2 text-white/70 hover:bg-white/15 hover:text-white disabled:opacity-30";
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4 rounded-md border border-line p-6">
        <button type="button" onClick={() => setOn(true)} className="inline-flex items-center gap-2 rounded bg-fg px-4 py-2.5 font-medium text-bg hover:opacity-85"><Play size={16} aria-hidden /> Start from page {page + 1}</button>
        <label className="flex items-center gap-2 text-sm">Page
          <input type="number" min={1} max={last + 1} value={page + 1} onChange={(e) => go(Number(e.target.value) - 1)} className="h-9 w-20 rounded border border-line bg-bg px-2.5 font-mono" /> of {last + 1}
        </label>
      </div>
      {on && (
        <div ref={stage} role="region" aria-label="Presentation" tabIndex={-1} onKeyDown={key} onClick={() => go(page + 1)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black outline-none">
          {url && <img src={url} alt={`Page ${page + 1}`} className="max-h-full max-w-full" />}
          <div onClick={(e) => e.stopPropagation()} className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-gradient-to-t from-black/70 p-2 font-mono text-xs text-white/80 opacity-60 focus-within:opacity-100 hover:opacity-100">
            <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => go(page - 1)} className={button}><ChevronLeft size={18} /></button>
            <span aria-live="polite">{page + 1} / {last + 1}</span>
            <button type="button" aria-label="Next page" disabled={page === last} onClick={() => go(page + 1)} className={button}><ChevronRight size={18} /></button>
            <button type="button" aria-label="End presentation" onClick={stop} className={button}><X size={18} /></button>
          </div>
        </div>
      )}
    </>
  );
}
