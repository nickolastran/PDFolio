import { ChevronDown, Search } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { SOURCE, STATIC, type ToolList } from "../api";
import { CATEGORIES, CATEGORY_INFO, TOOLS, type Tool } from "../tools";

export function ToolIcon({ tool, size = 28 }: { tool: Tool; size?: number }) {
  const hue = CATEGORY_INFO[tool.category].hue;
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-md"
      style={{ width: size, height: size, color: hue, background: `color-mix(in srgb, ${hue} 14%, transparent)` }}
    >
      <tool.icon size={Math.round(size * 0.57)} />
    </span>
  );
}

/** Search box plus every tool in category columns. Used on the home page and in the header menu. */
/** `menu` is the header dropdown: compact columns, names only, plus a "See all tools" link. */
export function ToolGrid({ server, shortcut, menu }: { server: ToolList | null; shortcut?: boolean; menu?: boolean }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [shortcut]);

  const q = query.trim().toLowerCase();
  const match = (t: Tool) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);

  return (
    <>
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex h-11 w-full items-center gap-2 rounded-lg border border-line bg-subtle px-3 sm:w-96 focus-within:border-fg">
          <Search size={16} aria-hidden className="text-muted" />
          <span className="sr-only">Find a tool</span>
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a PDF tool…"
            className="w-full bg-transparent text-sm outline-none focus-visible:outline-none placeholder:text-muted"
          />
        </label>
        <p className="text-sm text-muted">
          {STATIC && server ? Object.keys(server.tools).length : TOOLS.length} free tools. {STATIC ? "Your files never leave your device." : "Files are deleted within an hour."}
          {menu && <> <Link to="/" className="font-medium text-fg hover:underline">See all tools</Link></>}
        </p>
      </div>

      {menu && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
          {CATEGORIES.map((cat) => {
            const tools = TOOLS.filter((t) => t.category === cat && match(t));
            if (!tools.length) return null;
            const info = CATEGORY_INFO[cat];
            return (
              <section key={cat} aria-label={info.label}>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{info.label}</h2>
                {info.note && <p className="mt-1 text-xs text-muted">{info.note}</p>}
                <ul className="mt-3 grid gap-1">
                  {tools.map((t) => (
                    <li key={t.id}>
                      <Link
                        to={`/${t.id}`}
                        className={`-mx-2 flex items-center gap-3 rounded px-2 py-1.5 text-sm font-medium hover:bg-subtle ${!server || t.id in server.tools ? "" : "text-muted"}`}
                      >
                        <ToolIcon tool={t} size={28} />
                        {t.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {!menu && CATEGORIES.map((cat) => {
        const tools = TOOLS.filter((t) => t.category === cat && match(t));
        if (!tools.length) return null;
        const info = CATEGORY_INFO[cat];
        return (
          <section key={cat} aria-labelledby={`cat-${cat}`} className="grid gap-3 border-t border-line py-6 md:grid-cols-[180px_1fr]">
            <div className="pt-2">
              <h2 id={`cat-${cat}`} className="text-sm font-medium text-muted">{info.label}</h2>
              {info.note && <p className="mt-1 text-xs text-muted">{info.note}</p>}
            </div>
            <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map((t) => {
                const ready = !server || t.id in server.tools;
                return (
                  <li key={t.id}>
                    <Link
                      to={`/${t.id}`}
                      className={`-mx-2 flex gap-3 rounded px-2 py-2 hover:bg-subtle ${ready ? "" : "text-muted"}`}
                    >
                      <ToolIcon tool={t} size={32} />
                      <span>
                        <span className="block font-medium">{t.name}</span>
                        <span className="block text-sm text-muted">{ready ? t.description : STATIC ? "Self-hosted version only" : t.ai ? "Off on this server" : "Not available yet"}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {!TOOLS.some(match) && <p className="border-t border-line py-6 text-muted">No tool matches “{query}”.</p>}
    </>
  );
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown size={16} aria-hidden className="shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-3 pb-5 leading-relaxed text-muted">{children}</div>
    </details>
  );
}

const toolLinks = (ids: string[]) =>
  TOOLS.filter((t) => ids.includes(t.id)).map((t, i) => (
    <span key={t.id}>{i > 0 && ", "}<Link to={`/${t.id}`} className="text-fg underline underline-offset-2">{t.name}</Link></span>
  ));

export default function Home({ server }: { server: ToolList | null }) {
  const mb = server?.limits.file_mb;
  return (
    <>
      <div className="mb-10 max-w-3xl">
        <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Every PDF tool, none of the clutter</h1>
        <p className="mt-4 text-lg text-muted">
          Merge, split, compress, convert, edit, sign and protect PDFs. No account, no ads.{" "}
          {STATIC ? "Everything runs in your browser, so your files are never uploaded." : "Files are processed in your browser or in an isolated sandbox, and deleted automatically within an hour."}
        </p>
      </div>

      <ToolGrid server={server} shortcut />

      {/* Divider runs edge to edge: border-image outset paints past the container without causing scroll. */}
      <div aria-hidden className="mt-20 h-px [border-image:linear-gradient(var(--line),var(--line))_fill_0//0_100vw]" />
      <section className="mx-auto max-w-3xl pt-10">
        <h2 className="text-2xl font-semibold tracking-tight">Free PDF tools in your browser</h2>
        <p className="mt-3 mb-4 leading-relaxed text-muted">
          PDFolio is a free set of {TOOLS.length} PDF and document tools. Use them from any modern browser without
          creating an account or installing anything.
        </p>
        <div className="border-t border-line">
          <Fold title="PDF tasks by format">
            <p>To PDF: {toolLinks(["jpg-to-pdf", "word-to-pdf", "pptx-to-pdf", "xlsx-to-pdf", "html-to-pdf", "convert"])}.</p>
            <p>From PDF: {toolLinks(["pdf-to-jpg", "pdf-to-word", "pdf-to-pptx", "pdf-to-xlsx", "pdf-to-pdfa", "pdf-to-md"])}.</p>
          </Fold>
          {STATIC ? (
            <Fold title="How PDFolio works">
              <p>You pick a tool and add your files. Your own browser does the work with a PDF engine (MuPDF) that this site
                downloads once. Nothing is uploaded, and closing the tab clears everything.</p>
              <p>A few tools, such as Word to PDF and OCR, need programs that can't run in a browser. They're in
                the <a href={SOURCE} target="_blank" rel="noreferrer" className="text-fg underline underline-offset-2">self-hosted version</a>.</p>
            </Fold>
          ) : (
            <>
              <Fold title="How PDFolio works">
                <p>You pick a tool and add your files. Many tools run right in your browser, and each tool's page says so. For the rest, the server runs the
                  job in a locked-down sandbox with no network access that can only see that one job's files. Your uploads are deleted as soon as the job ends, and the
                  result is deleted after you download it (if you choose) or after one hour.</p>
              </Fold>
              <Fold title="Why the sandbox matters">
                <p>PDFs and Office files are complex formats. If a file is built to attack a parser, the sandbox keeps it
                  away from other people's files, the network and the rest of the server. See the <Link to="/privacy" className="text-fg underline underline-offset-2">Privacy Policy</Link> for details.</p>
              </Fold>
            </>
          )}
          <Fold title="Every PDF tool, by task">
            {CATEGORIES.map((c) => (
              <p key={c}><span className="font-medium text-fg">{CATEGORY_INFO[c].label}:</span> {toolLinks(TOOLS.filter((t) => t.category === c).map((t) => t.id))}.</p>
            ))}
          </Fold>
        </div>

        <h2 className="mt-14 mb-4 text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
        <div className="border-t border-line">
          <Fold title="Is PDFolio really free?"><p>Yes. There are no accounts, no paid plans and no ads.</p></Fold>
          <Fold title="Are my files uploaded to a server?">
            <p>{STATIC ? "No. Everything happens in your browser. You can disconnect from the internet after the first tool loads and keep working."
              : "Some are. Tools that run in your browser never send your files anywhere, and say so on their page. The others send files to the PDFolio server, which deletes them automatically within an hour. Previews are always drawn in your browser."}</p>
          </Fold>
          <Fold title="Do I need to install anything or create an account?"><p>No. Open a tool and add your files.</p></Fold>
          <Fold title="Does it work on phones and tablets?"><p>Yes, in any modern mobile browser.</p></Fold>
          <Fold title="Is there a file size limit?">
            <p>{mb ? `Each file can be up to ${mb} MB, and up to ${server.limits.total_mb} MB per job.` : "Yes, there is a per-file and per-job limit."} Very long documents may also hit a page limit.</p>
          </Fold>
          {!STATIC && <Fold title="Do the AI tools upload my PDF?">
            <p>Summarize, Translate and Markdown with AI send the PDF's text (not the file) to Anthropic, and only after
              you tick the box agreeing to it. They're off unless the server owner turns them on.</p>
          </Fold>}
        </div>
      </section>
    </>
  );
}
