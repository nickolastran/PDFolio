import { ChevronDown, ChevronUp, Search, X, ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useMemo, useRef, useState } from "react";
import { find } from "../engine";
import type { Hit } from "../engine/redact";
import { openPdf, renderPage } from "../pdf";
import { IconButton } from "./FileList";

export type Viewable = { blob: Blob; name: string };

const kindOf = (name: string, type = "") =>
  type === "application/pdf" || /\.pdf$/i.test(name) ? "pdf"
    : type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(name) ? "image"
    : /\.(md|txt)$/i.test(name) ? "text" : null;

/** Whether a file with this name can be previewed. */
export const canView = (name: string) => kindOf(name) !== null;

/** Full-screen preview of a PDF, image or text file, rendered in the browser. */
export default function Viewer({ file, onClose }: { file: Viewable; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const kind = kindOf(file.name, file.blob.type);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} onClose={onClose} aria-label={`Preview of ${file.name}`}
      className="m-auto h-[92vh] w-[min(960px,94vw)] max-w-none rounded-md border border-line bg-bg p-0 text-fg backdrop:bg-black/60">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <p className="min-w-0 flex-1 truncate font-medium">{file.name}</p>
          <button type="button" autoFocus onClick={() => dialog.current?.close()} aria-label="Close preview"
            className="rounded p-1 text-muted hover:bg-subtle hover:text-fg">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div ref={setScroller} className="flex-1 overflow-auto bg-subtle p-4">
          {kind === "pdf" && scroller && <PdfPages blob={file.blob} root={scroller} />}
          {kind === "image" && <ImagePreview blob={file.blob} />}
          {kind === "text" && <TextPreview blob={file.blob} />}
        </div>
      </div>
    </dialog>
  );
}

/** The viewer tool: the same pages, on the page itself, with zoom and search. */
export function Reader({ file }: { file: File }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setScroller} className="h-[80vh] overflow-auto rounded-md border border-line bg-subtle px-4 pb-4">
      {scroller && <PdfPages blob={file} root={scroller} tools />}
    </div>
  );
}

function PdfPages({ blob, root, tools }: { blob: Blob; root: HTMLElement; tools?: boolean }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [aspect, setAspect] = useState(1 / 1.414);
  const [error, setError] = useState<string>();
  const [zoom, setZoom] = useState(100);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let close = () => {}, live = true;
    openPdf(blob).then(async (r) => {
      if (!live) return r.close();
      close = r.close;
      if (!r.doc) return setError(r.error);
      const vp = (await r.doc.getPage(1)).getViewport({ scale: 1 });
      if (!live) return;
      setAspect(vp.width / vp.height);
      setDoc(r.doc);
    });
    return () => { live = false; close(); };
  }, [blob]);

  useEffect(() => {
    const term = query.trim();
    setHits(null);
    if (!term) return;
    let live = true;
    const timer = setTimeout(() => find(blob as File, [term]).then((h) => { if (live) { setHits(h); setAt(0); } }, () => live && setHits([])), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [blob, query]);
  useEffect(() => {
    const h = hits?.[at], page = h && (list.current?.children[h.page] as HTMLElement | undefined);
    if (h && page) root.scrollTo({ top: page.offsetTop - list.current!.offsetTop + page.offsetHeight * h.y - 120 });
  }, [hits, at, root]);

  if (error) return <p role="alert" className="pt-4">{error}</p>;
  if (!doc) return <p role="status" className="pt-4 text-muted">Loading</p>;
  const step = (by: number) => hits?.length && setAt((at + by + hits.length) % hits.length);
  return (
    <>
      {tools && (
        <div className="sticky top-0 z-10 -mx-4 mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-bg px-4 py-2 text-sm">
          <span className="flex items-center gap-1">
            <IconButton label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><ZoomOut size={18} /></IconButton>
            <span className="w-12 text-center font-mono text-xs" aria-live="polite">{zoom}%</span>
            <IconButton label="Zoom in" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}><ZoomIn size={18} /></IconButton>
          </span>
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded border border-line px-2.5 focus-within:border-fg sm:max-w-80">
            <Search size={16} aria-hidden className="text-muted" /><span className="sr-only">Search in this PDF</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && step(e.shiftKey ? -1 : 1)} placeholder="Search in this PDF" className="w-full bg-transparent outline-none focus-visible:outline-none" />
          </label>
          {query.trim() && (
            <span className="flex items-center gap-1" role="status">
              {!hits ? "Searching" : hits.length ? `${at + 1} of ${hits.length}` : "No matches"}
              {hits && hits.length > 1 && <><IconButton label="Previous match" onClick={() => step(-1)}><ChevronUp size={16} /></IconButton><IconButton label="Next match" onClick={() => step(1)}><ChevronDown size={16} /></IconButton></>}
            </span>
          )}
        </div>
      )}
      <ol ref={list} className="mx-auto space-y-4" style={{ width: `${zoom}%`, maxWidth: zoom > 100 ? undefined : `${(48 * zoom) / 100}rem` }}>
        {Array.from({ length: doc.numPages }, (_, i) => (
          <li key={i}>
            <div className="relative">
              <LazyPage doc={doc} index={i} aspect={aspect} root={root} />
              {hits?.map((h, n) => h.page === i && (
                <span key={n} aria-hidden className={`absolute mix-blend-multiply ${n === at ? "bg-orange-400" : "bg-yellow-300"}`} style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` }} />
              ))}
            </div>
            <p className="mt-1 text-center font-mono text-xs text-muted">{i + 1} / {doc.numPages}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Renders a page only once it scrolls near the viewport, so long PDFs open instantly. */
function LazyPage({ doc, index, aspect, root }: { doc: PDFDocumentProxy; index: number; aspect: number; root: HTMLElement }) {
  const box = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<{ url: string; width: number; height: number } | null>(null);

  useEffect(() => {
    let url = "";
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      renderPage(doc, index, 1400).then((r) => {
        url = r.url;
        setImg(r);
      });
    }, { root, rootMargin: "800px" }); // root: the dialog scrolls, not the window
    io.observe(box.current!);
    return () => {
      io.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc, index, root]);

  return (
    <div ref={box} className="border border-line bg-white" style={{ aspectRatio: img ? `${img.width / img.height}` : `${aspect}` }}>
      {img && <img src={img.url} alt={`Page ${index + 1}`} className="h-full w-full" />}
    </div>
  );
}

function ImagePreview({ blob }: { blob: Blob }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="" className="mx-auto max-h-full max-w-full border border-line" />;
}

function TextPreview({ blob }: { blob: Blob }) {
  const [text, setText] = useState("");
  useEffect(() => { blob.text().then(setText); }, [blob]);
  return <pre className="mx-auto max-w-3xl whitespace-pre-wrap rounded border border-line bg-bg p-5 font-mono text-sm leading-relaxed">{text}</pre>;
}
