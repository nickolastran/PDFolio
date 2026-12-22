import {
  ChevronLeft, ChevronRight, Highlighter, ImagePlus, MessageSquare, Pencil, Plus, Signature as SignatureIcon, Square, Strikethrough, Type, Underline, X, type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { find } from "../engine";
import type { Hit } from "../engine/redact";
import { openPdf, renderPage } from "../pdf";
import { IconButton } from "./FileList";
import SignaturePad, { type Signature } from "./SignaturePad";

export type PlaceMode = "sign" | "annotate" | "redact" | "edit" | "screenshot";
export type Extra = { options: object; files?: File[] } | null;
type Kind = "text" | "image" | "sign" | "highlight" | "underline" | "strike" | "draw" | "box" | "comment" | "area";
type Picture = { file: File; url: string; aspect: number };
type Mark = {
  id: number; kind: Kind; page: number; x: number; y: number; w: number; h: number; text: string; color: string; size: number; pic?: Picture; points?: [number, number][];
};

const KINDS: { kind: Kind; name: string; icon: LucideIcon; hint: string }[] = [
  { kind: "text", name: "Text", icon: Type, hint: "Click or drag where the text should go, then type. Drag its border to move it." },
  { kind: "image", name: "Picture", icon: ImagePlus, hint: "Click or drag where the picture should go." },
  { kind: "sign", name: "Signature", icon: SignatureIcon, hint: "Click or drag where your signature should go." },
  { kind: "highlight", name: "Highlight", icon: Highlighter, hint: "Drag over the words to highlight." },
  { kind: "underline", name: "Underline", icon: Underline, hint: "Drag over the words to underline." },
  { kind: "strike", name: "Cross out", icon: Strikethrough, hint: "Drag over the words to cross out." },
  { kind: "draw", name: "Draw", icon: Pencil, hint: "Hold down and draw on the page." },
  { kind: "box", name: "Box", icon: Square, hint: "Drag to draw a box." },
  { kind: "comment", name: "Comment", icon: MessageSquare, hint: "Click where the comment icon should go, then type." },
];
const START: Record<PlaceMode, Kind> = { sign: "sign", annotate: "text", redact: "area", screenshot: "area", edit: "text" };
const HINT: Record<PlaceMode, string> = {
  sign: "Click or drag on the page to place your signature.",
  annotate: "Drag on the page to add a note, then type. Drag its border to move it.",
  redact: "Drag over anything you want removed, or list words to remove from every page.",
  screenshot: "Drag over the part of the page you want to save.",
  edit: "",
};
const ADD_LABEL: Record<PlaceMode, string> = { sign: "Add signature", annotate: "Add note", redact: "Add area", screenshot: "Add area", edit: "Add to page" };
const COLORS: [string, string][] = [["#000000", "Black"], ["#d11a2a", "Red"], ["#1d4ed8", "Blue"], ["#15803d", "Green"], ["#ffd400", "Yellow"]];
const CLICKABLE: Kind[] = ["text", "image", "sign", "comment"]; // a plain click places these; the rest need a drag
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const field = "rounded border border-line bg-bg px-2.5 text-sm focus:border-fg focus:outline-none";
let nextId = 0;

type Gesture = { type: "new" | "move" | "resize"; x: number; y: number; mark?: Mark; points: [number, number][] };

export default function Placer({ file, mode, onChange }: { file: File; mode: PlaceMode; onChange: (e: Extra) => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(0);
  const [image, setImage] = useState<Awaited<ReturnType<typeof renderPage>> | null>(null);
  const [isScan, setIsScan] = useState(false);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [kind, setKind] = useState<Kind>(START[mode]);
  const [color, setColor] = useState("#000000");
  const [terms, setTerms] = useState("");
  const [hits, setHits] = useState<{ key: string; list: Hit[] | null } | null>(null); // list is null if search failed
  const [sig, setSig] = useState<Signature | null>(null);
  const [pic, setPic] = useState<Picture | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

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
    let url = "", live = true;
    renderPage(doc, page, 1400).then((img) => {
      if (!live) return URL.revokeObjectURL(img.url);
      url = img.url;
      setImage(img);
    });
    if (mode === "redact") doc.getPage(page + 1).then((p) => p.getTextContent()).then((t) => live && setIsScan(!t.items.some((i) => "str" in i && i.str.trim())));
    return () => { live = false; URL.revokeObjectURL(url); };
  }, [doc, page, mode]);

  // Redact: show every match before anything is removed.
  const termList = [...new Set(terms.split(/[\n,]/).map((t) => t.trim()).filter(Boolean))];
  const termKey = termList.join("\n");
  useEffect(() => {
    if (!termKey) return setHits(null);
    let live = true;
    const timer = setTimeout(() => {
      find(file, termKey.split("\n")).then((list) => live && setHits({ key: termKey, list }), () => live && setHits({ key: termKey, list: null }));
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [file, termKey]);
  const searched = hits?.key === termKey ? hits : null;
  const missing = searched?.list ? termList.filter((t) => !searched.list!.some((h) => h.term === t)) : [];

  useEffect(() => {
    const strip = marks.map(({ page, x, y, w, h }) => ({ page, x, y, w, h }));
    const written = marks.every((m) => (m.kind !== "text" && m.kind !== "comment") || m.text.trim());
    if (mode === "sign") onChange(sig && marks.length ? { options: { places: strip }, files: [sig.file] } : null);
    else if (mode === "annotate") onChange(marks.length && written ? { options: { notes: marks.map((m, i) => ({ ...strip[i], text: m.text })) } } : null);
    else if (mode === "screenshot") onChange(marks.length ? { options: { areas: strip } } : null);
    else if (mode === "redact") onChange((marks.length || termList.length) && (!termList.length || (searched && !missing.length)) ? { options: { areas: strip, terms: termList } } : null);
    else {
      const files = [...new Set(marks.flatMap((m) => (m.pic ? [m.pic.file] : [])))];
      onChange(marks.length && written ? {
        files,
        options: { marks: marks.map((m, i) => ({
          ...strip[i], kind: m.pic ? "image" : m.kind, text: m.text, size: m.size, color: rgb(m.color), points: m.points, file: m.pic && files.indexOf(m.pic.file) + 1,
        })) },
      } : null);
    }
  }, [marks, sig, termKey, hits, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p role="alert" className="rounded-md border border-fg p-6">{error}</p>;
  if (!doc || !image) return <p role="status" className="rounded-md border border-line p-6 text-muted">Reading pages</p>;

  const aspect = image.width / image.height;
  const picture = kind === "sign" ? sig : kind === "image" ? pic : null;
  const blocked = (kind === "sign" && !sig) || (kind === "image" && !pic);
  const make = (b: Partial<Mark>): Mark => ({
    id: ++nextId, kind, page, x: 0, y: 0, w: 0, h: 0, text: "", color: kind === "highlight" && color === "#000000" ? "#ffd400" : color, size: 12,
    pic: mode === "edit" && picture ? picture : undefined, ...b,
  });
  function defaultMark(cx = 0.5, cy = 0.5): Mark {
    let w = 0.4, h = kind === "text" ? 0.08 : 0.05;
    if (picture) {
      w = 0.25;
      h = Math.min(0.9, (w * aspect) / picture.aspect);
    } else if (kind === "comment") [w, h] = [20 / image!.points, (20 / image!.points) * aspect];
    const corner = kind === "text" || kind === "comment"; // text starts where you click; pictures centre there
    return make({ x: clamp(corner ? cx : cx - w / 2, 0, 1 - w), y: clamp(corner ? cy : cy - h / 2, 0, 1 - h), w, h });
  }
  const add = (m: Mark) => setMarks((cur) => (mode === "screenshot" ? [m] : [...cur, m]));
  const update = (id: number, patch: Partial<Mark>) => setMarks((cur) => cur.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  const remove = (id: number) => setMarks((cur) => cur.filter((m) => m.id !== id));
  const shift = (m: Mark, dx: number, dy: number): Partial<Mark> => {
    const x = clamp(m.x + dx, 0, 1 - m.w), y = clamp(m.y + dy, 0, 1 - m.h);
    return { x, y, points: m.points?.map(([px, py]) => [px + x - m.x, py + y - m.y]) };
  };
  const stretch = (m: Mark, dx: number, dy: number): Partial<Mark> => ({ w: clamp(m.w + dx, 0.02, 1 - m.x), h: clamp(m.h + dy, 0.01, 1 - m.y) });

  const point = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  function down(e: React.PointerEvent) {
    const t = e.target as HTMLElement;
    if (e.button !== 0 || t.closest("button, textarea, input")) return;
    const p = point(e), id = Number(t.closest<HTMLElement>("[data-mark]")?.dataset.mark);
    const mark = kind === "draw" ? undefined : marks.find((m) => m.id === id); // a pen draws over anything
    if (!mark && blocked) return;
    gesture.current = { type: mark ? (t.dataset.resize ? "resize" : "move") : "new", ...p, mark, points: [[p.x, p.y]] };
    area.current!.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g) return;
    const p = point(e);
    if (g.type === "move") return update(g.mark!.id, shift(g.mark!, p.x - g.x, p.y - g.y));
    if (g.type === "resize") return update(g.mark!.id, stretch(g.mark!, p.x - g.x, p.y - g.y));
    g.points.push([p.x, p.y]);
    setDraft(drawn(g, p));
  }
  function drawn(g: Gesture, p: { x: number; y: number }): Mark {
    const xs = kind === "draw" ? g.points.map((q) => q[0]) : [g.x, p.x], ys = kind === "draw" ? g.points.map((q) => q[1]) : [g.y, p.y];
    const x = Math.min(...xs), y = Math.min(...ys);
    return make({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, points: kind === "draw" ? [...g.points] : undefined });
  }
  function up(e: React.PointerEvent) {
    const g = gesture.current;
    gesture.current = null;
    setDraft(null);
    if (!g || g.type !== "new") return;
    const p = point(e), m = drawn(g, p);
    const dragged = m.w > 0.01 && m.h > 0.01;
    if (kind === "draw") { if (g.points.length > 2) add({ ...m, w: Math.max(m.w, 0.005), h: Math.max(m.h, 0.005) }); }
    else if (kind === "comment") add(defaultMark(p.x, p.y));
    else if (dragged || (m.w > 0.01 && ["highlight", "underline", "strike"].includes(kind))) add({ ...m, h: Math.max(m.h, 0.012) });
    else if (CLICKABLE.includes(kind) && mode !== "annotate") add(defaultMark(p.x, p.y));
  }
  function key(e: React.KeyboardEvent, m: Mark) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Delete" || e.key === "Backspace") return remove(m.id);
    const d = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!d) return;
    e.preventDefault();
    update(m.id, e.shiftKey ? stretch(m, d[0], d[1]) : shift(m, d[0], d[1]));
  }
  async function choosePicture(f?: File) {
    if (!f) return;
    const url = URL.createObjectURL(f), img = new Image();
    img.src = url;
    await img.decode().then(() => setPic({ file: f, url, aspect: img.naturalWidth / img.naturalHeight }), () => setPic(null));
  }

  const noun = (m: Mark) => (mode === "sign" ? "Signature" : mode === "annotate" ? "Note" : m.kind === "area" ? "Area" : KINDS.find((k) => k.kind === m.kind)!.name);
  const label = (m: Mark, i: number) => `${noun(m)} ${i + 1}, page ${m.page + 1}`;
  const style = (b: { x: number; y: number; w: number; h: number }) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  const look: Record<Kind, string> = {
    area: mode === "redact" ? "bg-black/85 border border-black" : "border-2 border-dashed border-black bg-white/20", sign: "border border-dashed border-black/60", image: "border border-dashed border-black/60",
    text: mode === "annotate" ? "border-4 border-black/40 bg-white/70" : "border-4 border-[#3e63dd]/40 hover:border-[#3e63dd]/70", highlight: "", underline: "", strike: "", draw: "", box: "", comment: "rounded bg-[#ffd92e] border border-black",
  };
  const write = (m: Mark, i: number) => (
    <textarea aria-label={label(m, i)} value={m.text} autoFocus={!m.text} placeholder="Type here" onChange={(e) => update(m.id, { text: e.target.value })}
      className={`cursor-text resize-none select-text focus:outline-none ${m.kind === "comment"
        ? "absolute left-0 top-full z-10 mt-1 hidden h-20 w-56 rounded border border-black bg-white p-2 text-sm text-black group-focus-within:block group-hover:block"
        : "block h-full w-full overflow-hidden bg-transparent p-[2px] leading-tight"}`}
      style={m.kind === "text" ? { color: m.color, fontSize: `${(m.size / image.points) * 100}cqw` } : undefined} />
  );
  const body = (m: Mark) => {
    const src = m.pic?.url ?? (mode === "sign" ? sig?.url : undefined);
    if (src) return <img src={src} alt="" draggable={false} className="pointer-events-none h-full w-full object-contain" />;
    if (m.kind === "highlight") return <span className="block h-full mix-blend-multiply" style={{ background: m.color, opacity: 0.6 }} />;
    if (m.kind === "underline") return <span className="block h-full border-b-2" style={{ borderColor: m.color }} />;
    if (m.kind === "strike") return <span className="block h-1/2 border-b-2" style={{ borderColor: m.color }} />;
    if (m.kind === "box") return <span className="block h-full border-2" style={{ borderColor: m.color }} />;
    if (m.kind === "draw") return (
      <svg viewBox={`${m.x} ${m.y} ${Math.max(m.w, 0.001)} ${Math.max(m.h, 0.001)}`} preserveAspectRatio="none" className="pointer-events-none h-full w-full overflow-visible">
        <polyline points={m.points!.map((p) => p.join()).join(" ")} fill="none" stroke={m.color} strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    );
    return null;
  };
  const pageHits = searched?.list?.filter((h) => h.page === page) ?? [];

  return (
    <div className="space-y-6">
      {mode === "edit" && (
        <div className="space-y-4 rounded-md border border-line p-4">
          <div role="radiogroup" aria-label="What to add" className="flex flex-wrap gap-1.5">
            {KINDS.map((k) => (
              <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => setKind(k.kind)}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-sm ${kind === k.kind ? "border-fg bg-fg text-bg" : "border-line hover:bg-subtle"}`}>
                <k.icon size={16} aria-hidden /> {k.name}
              </button>
            ))}
          </div>
          {!["image", "sign", "comment"].includes(kind) && (
            <div role="radiogroup" aria-label="Color" className="flex items-center gap-2 text-sm">Color
              {COLORS.map(([c, name]) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={name} title={name} onClick={() => setColor(c)}
                  className={`size-6 rounded-full border border-line ${color === c ? "outline outline-2 outline-offset-2 outline-fg" : ""}`} style={{ background: c }} />
              ))}
            </div>
          )}
          {kind === "image" && (
            <label className="block text-sm font-medium">Picture to add
              <input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" onChange={(e) => choosePicture(e.target.files?.[0])} className="mt-1.5 block text-sm font-normal" />
            </label>
          )}
        </div>
      )}
      {(mode === "sign" || kind === "sign") && <SignaturePad onChange={setSig} />}
      {mode === "redact" && (
        <div>
          <label htmlFor="terms" className="text-sm font-medium">Words to remove everywhere</label>
          <textarea id="terms" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="One per line, or separated by commas" className={`mt-1.5 w-full py-2 ${field}`} />
          <div role="status" className="mt-1.5 text-sm">
            {termList.length > 0 && !searched && <p className="text-muted">Searching</p>}
            {searched?.list && (
              <ul className="flex flex-wrap gap-x-5 gap-y-1">
                {termList.map((t) => {
                  const mine = searched.list!.filter((h) => h.term === t);
                  const next = mine.find((h) => h.page > page) ?? mine[0];
                  return (
                    <li key={t}>“{t}”: {mine.length
                      ? <>{mine.length} found <button type="button" onClick={() => setPage(next.page)} className="underline underline-offset-2">Show on page {next.page + 1}</button></>
                      : <span className="font-medium">not found</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            {missing.length > 0 && <p className="mt-2">Check the spelling, or take the missing {missing.length === 1 ? "word" : "words"} off the list to continue. Words in a scan or picture can't be searched, so draw a box over those.</p>}
          </div>
        </div>
      )}

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
          <p className="mr-auto text-muted">
            {blocked ? (kind === "sign" ? "Make your signature above first." : "Choose a picture above first.") : mode === "edit" ? KINDS.find((k) => k.kind === kind)!.hint : HINT[mode]}
          </p>
          {kind !== "draw" && (
            <button type="button" disabled={blocked} onClick={() => add(defaultMark())}
              className="inline-flex items-center gap-1.5 rounded border border-line px-2.5 py-1 hover:bg-subtle disabled:opacity-30">
              <Plus size={16} aria-hidden /> {ADD_LABEL[mode]}
            </button>
          )}
          <span className="inline-flex items-center gap-1">
            <IconButton label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></IconButton>
            <span className="font-mono text-xs" aria-live="polite">Page {page + 1} of {doc.numPages}</span>
            <IconButton label="Next page" disabled={page === doc.numPages - 1} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></IconButton>
          </span>
        </div>
        {mode === "redact" && isScan && <p className="mb-3 rounded border border-fg p-3 text-sm">This page looks like a scan. Its words are part of a picture, so draw boxes over anything you want removed.</p>}

        <div className="flex justify-center rounded-md border border-line bg-subtle p-4">
          <div ref={area} data-page="1" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { gesture.current = null; setDraft(null); }}
            className={`relative touch-none select-none [container-type:inline-size] ${blocked ? "" : "cursor-crosshair"}`} style={{ aspectRatio: `${aspect}`, width: "100%", maxWidth: 760 }}>
            <img src={image.url} alt={`Page ${page + 1}`} draggable={false} className="h-full w-full border border-line bg-white" />
            {pageHits.map((h, i) => <div key={i} data-hit className="pointer-events-none absolute border border-black bg-black/85" style={style(h)} />)}
            {marks.map((m, i) => m.page === page && (
              <div key={m.id} data-mark={m.id} tabIndex={0} role="button" style={style(m)} onKeyDown={(e) => key(e, m)}
                aria-label={`${label(m, i)}. Drag or use arrow keys to move it, Shift and arrows to resize, Delete to remove.`}
                className={`group absolute cursor-move ${look[m.kind]}`}>
                {m.kind === "text" || m.kind === "comment" ? write(m, i) : body(m)}
                {mode === "edit" && m.kind === "text" && (
                  <label className="absolute -top-8 left-0 hidden items-center gap-1.5 rounded border border-line bg-bg px-1.5 py-0.5 text-xs group-focus-within:flex group-hover:flex">Size
                    <input type="number" min={6} max={96} value={m.size} onChange={(e) => update(m.id, { size: clamp(Number(e.target.value), 1, 96) })} className="w-12 bg-transparent font-mono" />
                  </label>
                )}
                {m.kind !== "draw" && m.kind !== "comment" && (
                  <span data-resize="1" aria-hidden className="absolute -bottom-1.5 -right-1.5 hidden size-3 cursor-nwse-resize rounded-sm border border-white bg-black group-focus-within:block group-hover:block" />
                )}
                <button type="button" aria-label={`Remove ${label(m, i)}`} onClick={() => remove(m.id)}
                  className="absolute -right-2.5 -top-2.5 hidden cursor-pointer rounded-sm border border-line bg-bg p-0.5 group-focus-within:block group-hover:block">
                  <X size={12} aria-hidden />
                </button>
              </div>
            ))}
            {draft && <div className={`pointer-events-none absolute opacity-70 ${look[draft.kind] || (draft.kind === "draw" ? "" : "border border-black/50")}`} style={style(draft)}>{draft.kind === "text" || draft.pic ? null : body(draft)}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
