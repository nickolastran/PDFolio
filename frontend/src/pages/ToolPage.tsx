import { ArrowLeft, Check, Download, Eye } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { createJob, deleteJob, downloadUrl, fetchResult, getFormats, getJob, SOURCE, STATIC, type ToolList } from "../api";
import Dropzone from "../components/Dropzone";
import FileList, { formatSize, type Picked } from "../components/FileList";
import FormFiller from "../components/FormFiller";
import InspectView from "../components/InspectView";
import LivePreview from "../components/LivePreview";
import OptionFields, { defaults, visible, type Values } from "../components/OptionFields";
import PageEditor, { type PageRef } from "../components/PageEditor";
import Placer, { type Extra } from "../components/Placer";
import Presenter from "../components/Presenter";
import SplitPreview from "../components/SplitPreview";
import Viewer, { canView, Reader, type Viewable } from "../components/Viewer";
import { inspect, run } from "../engine";
import { kindOf, TOOLS, type Tool } from "../tools";
import { ToolIcon } from "./Home";

// id: the server's job. url: a result made in the browser.
type Phase =
  | { kind: "pick" }
  | { kind: "working"; id?: string; status: "queued" | "running" }
  | { kind: "done"; id?: string; url?: string; ext: string; note?: string }
  | { kind: "error"; message: string };

let nextId = 0;
const picked = (file: File): Picked => ({ id: String(++nextId), file });
/** A finished PDF on its way to the next tool. */
let handoff: File | null = null;

const countLabel = (max: number, min: number) =>
  max === 1 ? "One file" : min === max ? `${max} files` : min > 1 ? `${min}–${max} files` : `Up to ${max} files`;
const NEXT = ["compress", "merge", "organize", "page-numbers", "editor", "sign", "redact", "protect"];

export default function ToolPage({ server }: { server: ToolList | null }) {
  const { toolId } = useParams();
  const tool = TOOLS.find((t) => t.id === toolId);
  if (!tool) return <p>Tool not found. <Link to="/" className="underline">All tools</Link></p>;
  if (!server) return <p role="status" className="text-muted">Loading</p>; // a file added before this is known would be lost
  return <ToolView key={tool.id} tool={tool} server={server} />;
}

function Steps({ tool, now, what }: { tool: Tool; now: number; what: string }) {
  const steps = [`Add your ${what}`, tool.how, ...(tool.view ? [] : ["Check the result and download it"])];
  return (
    <ol aria-label="How it works" className="mt-6 grid gap-3 text-sm md:grid-cols-3">
      {steps.map((s, i) => {
        const done = i < now, current = i === now;
        return (
          <li key={s} aria-current={current ? "step" : undefined} className={`flex gap-3 rounded-md border p-3 ${current ? "border-fg" : "border-line text-muted"}`}>
            <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium ${done || current ? "bg-fg text-bg" : "bg-subtle"}`}>
              {done ? <Check size={14} aria-label="Done" /> : i + 1}
            </span>
            <span className="pt-0.5">{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ToolView({ tool, server }: { tool: Tool; server: ToolList | null }) {
  const spec = server?.tools[tool.id];
  const navigate = useNavigate();
  const [files, setFiles] = useState<Picked[]>(() => (handoff ? [picked(handoff)] : []));
  useEffect(() => { handoff = null; }, []);
  const [values, setValues] = useState<Values>(() => defaults(tool.fields));
  // Options and extra files produced by a page editor, placer or form filler (null: not ready).
  const [extra, setExtra] = useState<Extra>(null);
  const onPlan = useCallback((p: PageRef[] | null) => setExtra(p && { options: { pages: p } }), []);
  const [splitOk, setSplitOk] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "pick" });
  const [deleteAfter, setDeleteAfter] = useState(true);
  const [downloaded, setDownloaded] = useState(false);
  const [formats, setFormats] = useState<Record<string, string[]> | null>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [name, setName] = useState("");
  const [viewing, setViewing] = useState<Viewable | null>(null);
  const [result, setResult] = useState<Blob | null>(null);
  const [typed, setTyped] = useState("");
  const attempt = useRef(0); // ignores a browser result that arrives after "Start over"
  const hasTarget = tool.fields?.some((f) => f.type === "target");
  const first = files[0]?.file;
  const raw = useMemo(() => files.map((f) => f.file), [files]);

  useEffect(() => {
    if (hasTarget && !STATIC) getFormats().then(setFormats).catch(() => setFormats({}));
  }, [hasTarget]);
  const reachable = files.length && formats ? formats[kindOf(files[0].file.name)] ?? [] : null;
  const targetOk = !hasTarget || (reachable ?? []).includes(String(values.to));

  // Start from what the file says now, so saving doesn't wipe details by accident.
  const [infoFor, setInfoFor] = useState<File | null>(null); // the form appears once this matches the file
  useEffect(() => {
    if (tool.id !== "metadata" || !first) return;
    let live = true;
    inspect(first).then((r) => {
      if (!live) return;
      setValues((v) => ({ ...v, ...Object.fromEntries(Object.keys(v).map((k) => [k, r.info[k] ?? ""])) }));
      setInfoFor(first);
    }, (e) => live && setPhase({ kind: "error", message: e.message }));
    return () => { live = false; };
  }, [tool.id, first]);

  useEffect(() => {
    if (phase.kind !== "working" || !phase.id) return;
    const { id } = phase;
    const timer = setInterval(async () => {
      try {
        const s = await getJob(id);
        if (s.status === "done") {
          setName(s.name ?? "");
          setPhase({ kind: "done", id, ext: s.ext ?? "" });
        }
        else if (s.status === "failed") setPhase({ kind: "error", message: s.error ?? "Processing failed" });
        else if (s.status !== phase.status) setPhase({ ...phase, status: s.status });
      } catch (e) {
        setPhase({ kind: "error", message: (e as Error).message });
      }
    }, 700);
    return () => clearInterval(timer);
  }, [phase]);

  const options = Object.fromEntries(visible(tool.fields, values).filter((f) => !f.local).map((f) => [f.key, values[f.key]]));
  const tooBig = spec && files.some((f) => f.file.size > spec.file_mb * 1024 * 1024);
  const total = files.length + (tool.place === "sign" ? (extra?.files?.length ?? 0) : 0); // a signature image counts as a file
  const own = tool.place === "sign" ? 1 : 0;
  const needsExtra = Boolean(tool.pages || tool.place || tool.form);
  const matchOk = (tool.fields ?? []).every((f) => !f.matches || values[f.key] === values[f.matches]);
  const optional = tool.id === "metadata" || tool.id === "header-footer" || tool.id === "bates" || tool.id === "unlock" || tool.id === "change-password";
  const empty = visible(tool.fields, values).find((f) => ["text", "password", "date"].includes(f.type) && !f.matches && !String(values[f.key]).trim());
  const enoughFiles = Boolean(spec && files.length >= spec.min_files - own);
  const what = tool.accept.startsWith(".pdf") && !tool.accept.includes(".jpg") ? "PDF" : /^\.jpg/.test(tool.accept) ? "image" : tool.id === "watermark" ? "PDF" : "file";
  const whats = (n: number) => (n === 1 ? what : `${what}s`);
  // The server lays out HTML with a different engine, so a browser preview of that would mislead.
  const showPreview = tool.preview && (spec?.browser || tool.id !== "html-to-pdf") && enoughFiles && !tooBig && !(tool.id === "watermark" && values.mode === "image" && files.length < 2);

  /** Why the button is off, in words. Null when everything is ready. */
  const waiting = !spec ? "Loading"
    : !files.length ? `Add ${spec.max_files - own > 1 ? `your ${what}s` : `a ${what}`} to start.`
    : !enoughFiles ? `Add ${spec.min_files - own - files.length} more ${whats(spec.min_files - own - files.length)}.`
    : tooBig ? `A file is larger than ${spec.file_mb} MB.`
    : !targetOk ? "Choose a format to convert to."
    : tool.id === "watermark" && values.mode === "image" && files.length < 2 ? "Add the picture to use as the watermark."
    : tool.id === "split" && !splitOk ? "Choose where to cut."
    : tool.pages && !extra ? "Select at least one page."
    : tool.place && !extra ? { sign: "Make a signature and place it on a page.", annotate: "Add a note and type its text.", redact: "Mark what to remove. Words you list have to be found first.", screenshot: "Drag a box on the page first.", edit: "Add something to a page first." }[tool.place]
    : tool.form && !extra ? "This tool needs a PDF with form fields."
    : tool.id === "metadata" && infoFor !== first ? "Reading the file."
    : empty && !optional ? `Fill in “${empty.label}”.`
    : tool.id === "change-password" && !values.password ? "Type a new password."
    : !matchOk ? "Passwords don't match."
    : spec.browser && showPreview && previewError ? previewError
    : tool.ai && !aiConsent ? "Tick the box to agree first."
    : total > spec.max_files ? "Too many files." : null;

  function add(list: File[]) {
    if (!spec || !list.length) return;
    const items = list.map(picked), max = spec.max_files - own;
    setFiles((cur) => (max === 1 ? items.slice(0, 1) : [...cur, ...items].slice(0, max)));
  }
  async function start() {
    const all = [...raw, ...(extra?.files ?? [])], opts = { ...options, ...extra?.options };
    if (!spec!.browser) {
      try {
        setPhase({ kind: "working", id: (await createJob(tool.id, all, opts)).id, status: "queued" });
      } catch (e) {
        setPhase({ kind: "error", message: (e as Error).message });
      }
      return;
    }
    const mine = ++attempt.current;
    setPhase({ kind: "working", status: "running" });
    try {
      const r = await run(tool.id, all, opts);
      if (mine !== attempt.current) return;
      setResult(r.blob);
      setName(`${first.name.replace(/\.[^.]*$/, "")}-${tool.id}`);
      setPhase({ kind: "done", url: URL.createObjectURL(r.blob), ext: r.ext, note: r.note });
    } catch (e) {
      if (mine === attempt.current) setPhase({ kind: "error", message: (e as Error).message });
    }
  }
  function release() {
    attempt.current++;
    if (phase.kind !== "done") return;
    if (phase.url) URL.revokeObjectURL(phase.url);
    else if (phase.id && !(downloaded && deleteAfter)) deleteJob(phase.id);
  }
  function reset() {
    release();
    setFiles([]);
    setExtra(null);
    setPreviewError(null);
    setDownloaded(false);
    setResult(null);
    setPhase({ kind: "pick" });
  }
  function goBack() {
    release();
    setDownloaded(false);
    setResult(null);
    setPhase({ kind: "pick" });
  }
  async function getResult() {
    const blob = result ?? (await fetchResult((phase as { id: string }).id));
    setResult(blob);
    return blob;
  }
  const guard = (job: () => Promise<void>) => () => job().catch((e: Error) => setPhase({ kind: "error", message: e.message }));
  const fileName = phase.kind === "done" ? `${name.trim() || "result"}${phase.ext}` : "";
  const gone = phase.kind === "done" && !phase.url && downloaded && deleteAfter;
  const now = phase.kind === "done" ? 2 : enoughFiles ? 1 : 0;

  return (
    <>
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft size={16} aria-hidden /> All tools
      </Link>
      <h1 className="mt-4 flex items-center gap-3 text-[28px] font-semibold leading-tight tracking-tight"><ToolIcon tool={tool} size={40} />{tool.name}</h1>
      <p className="mt-2 text-muted">{tool.description}</p>

      {server && !spec ? (
        <div className="mt-10 border-t border-line pt-6">
          {STATIC ? (
            <>
              <p className="font-medium">This tool needs the self-hosted version.</p>
              <p className="mt-2 max-w-prose text-muted">It relies on programs that can't run inside a browser. You can run PDFolio on your own computer for free: <a href={SOURCE} target="_blank" rel="noreferrer" className="text-fg underline underline-offset-2">see the setup guide</a>.</p>
            </>
          ) : <p>This tool isn't available yet.</p>}
        </div>
      ) : (
        <>
          <Steps tool={tool} now={now} what={spec && spec.max_files - own > 1 && tool.id !== "watermark" ? `${what}s` : what} />
          <div className={`mt-8 grid gap-8 ${tool.view ? "" : "lg:grid-cols-[1fr_300px]"}`}>
            <div className="min-w-0">
              {/* Hidden rather than removed, so marks and selections survive an error or a second try. */}
              <div hidden={phase.kind !== "pick"}>
                  {files.length > 0 && <FileList files={files} setFiles={(f) => { setFiles(f); setExtra(null); setPreviewError(null); }} onPreview={(f) => setViewing({ blob: f.file, name: f.file.name })} />}
                  {first && tool.id === "split" && <SplitPreview key={files[0].id} file={first} values={values} onChange={setValues} onReady={setSplitOk} />}
                  {showPreview && <LivePreview tool={tool.id} files={raw} options={options} onOpen={setViewing} onError={setPreviewError} />}
                  {first && tool.view === "read" && <Reader key={files[0].id} file={first} />}
                  {first && tool.view === "present" && <Presenter key={files[0].id} file={first} />}
                  {first && tool.view === "inspect" && <InspectView key={files[0].id} file={first} />}
                  {files.length > 0 && needsExtra && (
                    <div className="mb-8">
                      {tool.pages && <PageEditor files={files} mode={tool.pages} onPlan={onPlan} />}
                      {tool.place && <Placer key={files[0].id} file={files[0].file} mode={tool.place} onChange={setExtra} />}
                      {tool.form && <FormFiller key={files[0].id} file={files[0].file} onChange={setExtra} />}
                    </div>
                  )}
                  {(!spec || files.length < spec.max_files - own) && (
                    <Dropzone accept={tool.accept} multiple={!spec || spec.max_files - own > 1} onFiles={add} compact={files.length > 0} what={spec && spec.max_files - own > 1 ? `${what}s` : what} />
                  )}
                  {tool.paste && !files.length && (
                    <div className="mt-6">
                      <label htmlFor="typed" className="text-sm font-medium">Or type or paste text</label>
                      <textarea id="typed" rows={8} value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1.5 w-full rounded border border-line bg-bg px-2.5 py-2 font-mono text-sm focus:border-fg focus:outline-none" />
                      <button type="button" disabled={!typed.trim()} onClick={() => add([new File([typed], `document${tool.paste}`, { type: "text/plain" })])} className="mt-2 rounded border border-line px-3 py-1.5 text-sm hover:bg-subtle disabled:opacity-30">Use this text</button>
                    </div>
                  )}
              </div>
              {phase.kind === "working" && (
                <div role="status" className="rounded-md border border-line p-6">
                  <p>{phase.status === "queued" ? "Waiting to start" : "Processing"}</p>
                  <div className="mt-3 h-1 overflow-hidden rounded bg-subtle" aria-hidden>
                    <div className="progress-indeterminate h-full w-2/5 bg-fg" />
                  </div>
                </div>
              )}
              {phase.kind === "done" && (
                <div role="status" className="rounded-md border border-line p-6">
                  <p className="font-medium">{gone ? "Downloaded. Files deleted from the server." : "Ready"}</p>
                  {phase.note && <p className="mt-2 text-sm">{phase.note}</p>}
                  {tool.id === "compress" && result && first && result.size < first.size && (
                    <p className="mt-2 text-sm">{formatSize(first.size)} is now {formatSize(result.size)}, {Math.round((1 - result.size / first.size) * 100)}% smaller.</p>
                  )}
                  {!gone && (
                    <>
                      <label htmlFor="out-name" className="mt-5 block text-sm font-medium">File name</label>
                      <div className="mt-1.5 flex max-w-md items-center rounded border border-line focus-within:border-fg">
                        <input id="out-name" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false}
                          className="h-9 min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none" />
                        <span className="pr-2.5 font-mono text-xs text-muted">{phase.ext}</span>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {canView(phase.ext) && (
                          <button type="button" onClick={guard(async () => setViewing({ blob: await getResult(), name: fileName }))}
                            className="inline-flex items-center gap-2 rounded border border-line px-4 py-2 hover:bg-subtle">
                            <Eye size={16} aria-hidden /> Preview
                          </button>
                        )}
                        <a href={phase.url ?? downloadUrl(phase.id!, deleteAfter, name.trim())} download={phase.url ? fileName : true} onClick={() => setDownloaded(true)}
                          className="inline-flex items-center gap-2 rounded bg-fg px-4 py-2 text-bg hover:opacity-85">
                          <Download size={16} aria-hidden /> Download
                        </a>
                      </div>
                      {phase.ext === ".pdf" && !["protect", "change-password"].includes(tool.id) && (
                        <div className="mt-6 border-t border-line pt-4 text-sm">
                          <h2 className="font-medium">Keep going with this PDF</h2>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {TOOLS.filter((t) => NEXT.includes(t.id) && t.id !== tool.id && server!.tools[t.id]).map((t) => (
                              <button key={t.id} type="button" className="rounded border border-line px-2.5 py-1 hover:bg-subtle"
                                onClick={guard(async () => {
                                  const blob = await getResult();
                                  handoff = new File([blob], fileName, { type: "application/pdf" });
                                  release();
                                  navigate(`/${t.id}`);
                                })}>{t.name}</button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              {phase.kind === "error" && (
                <div role="alert" className="rounded-md border border-fg p-6">
                  <p className="font-medium">{phase.message}</p>
                  <button type="button" onClick={() => setPhase({ kind: "pick" })} className="mt-4 rounded border border-line px-3 py-1.5 text-sm hover:bg-subtle">
                    Try again
                  </button>
                </div>
              )}
            </div>

            {(!tool.view || files.length > 0) && (
              <aside className={`self-start rounded-md border border-line p-5 ${tool.view ? "" : "lg:sticky lg:top-6"}`}>
                {tool.view ? (
                  <button type="button" onClick={reset} className="rounded border border-line px-4 py-2 text-sm hover:bg-subtle">Open another file</button>
                ) : phase.kind === "pick" ? (
                  <>
                    {tool.fields && (tool.id !== "metadata" || infoFor === first) && (
                      <div className="mb-5">
                        <OptionFields fields={tool.fields} values={values} onChange={setValues} reachable={reachable} />
                      </div>
                    )}
                    {spec && (
                      <p className="text-sm text-muted">
                        {countLabel(spec.max_files - own, Math.max(1, spec.min_files - own))},
                        up to <span className="font-mono">{spec.file_mb} MB</span>{spec.max_files - own > 1 && " each"}.
                      </p>
                    )}
                    {tool.ai && (
                      <div className="mt-5 rounded border border-fg p-3 text-sm">
                        <p>This tool sends the text of your PDF to Anthropic's API, a third-party service. Anthropic's data policies apply to it there.</p>
                        <label className="mt-3 flex items-start gap-2">
                          <input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} className="mt-0.5 accent-current" />
                          Send the text to Anthropic
                        </label>
                      </div>
                    )}
                    <button type="button" disabled={Boolean(waiting)} aria-describedby={waiting ? "waiting" : undefined} onClick={start}
                      className="mt-5 w-full rounded bg-fg px-4 py-2.5 font-medium text-bg hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-30">
                      {tool.place === "edit" ? "Save PDF" : tool.name}
                    </button>
                    {waiting && <p id="waiting" role="status" className="mt-2.5 text-sm">{waiting}</p>}
                  </>
                ) : (
                  <>
                    {phase.kind === "done" && phase.id && !downloaded && (
                      <label className="mb-4 flex items-start gap-2 text-sm">
                        <input type="checkbox" checked={deleteAfter} onChange={(e) => setDeleteAfter(e.target.checked)} className="mt-0.5 accent-current" />
                        Delete files from the server after download
                      </label>
                    )}
                    {phase.kind === "done" && (
                      <button type="button" onClick={goBack} className="mb-2 w-full rounded border border-line px-4 py-2 text-sm hover:bg-subtle">Change something</button>
                    )}
                    <button type="button" onClick={reset} className="w-full rounded border border-line px-4 py-2 text-sm hover:bg-subtle">
                      Start over
                    </button>
                  </>
                )}
                {spec && (
                  <p className="mt-5 border-t border-line pt-4 text-xs text-muted">
                    {spec.browser ? "This tool runs in your browser. Your files never leave this device." : "Files are processed privately and deleted automatically after 1 hour."}
                  </p>
                )}
              </aside>
            )}
          </div>
        </>
      )}
      {viewing && <Viewer file={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
