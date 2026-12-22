import { useState } from "react";
import { Eyebrow } from "./Info";

type Kind = "Added" | "Improved" | "Fixed";
type Release = { version: string; date: string; title: string; summary: string; changes: Partial<Record<Kind, string[]>> };

// Newest first. Add a release at the top.
const RELEASES: Release[] = [
  {
    version: "v0.3.0", date: "22 December 2026", title: "See it before you save it.",
    summary: "Live previews, clearer directions, 30 new tools, stronger redaction, and a version that runs entirely in your browser.",
    changes: {
      Added: [
        "Split shows the whole PDF. Click the scissors between pages to cut, and each file gets its own color.",
        "Live previews for merging, page numbers, watermarks, cropping and other tools that change how pages look.",
        "PDF editor: text, pictures, signatures, highlights, drawings and comments in one place.",
        "Page layout tools: resize, margins, pages per sheet, booklet and trim white space.",
        "Header and footer, dates, Bates numbering, flatten, reverse, duplicate, and merging front and back scans.",
        "PDF to PNG, WebP, text and HTML, and text or Markdown to PDF. Extract images and attachments.",
        "Viewer with search, presentation mode, Inspect PDF, and metadata editing and removal.",
        "Change password and restrict permissions.",
        "A browser-only version that can be hosted on GitHub Pages.",
      ],
      Improved: [
        "Every tool starts with three plain steps, and tells you what's missing when it can't start.",
        "Redact highlights every match before you apply it, and says when a word isn't in the PDF.",
        "Send a finished PDF straight to another tool, or go back and change something.",
        "Drag signatures, notes and redaction boxes to move or resize them.",
      ],
      Fixed: ["Redact now also removes the words from bookmarks, links, screen-reader text and hidden layers."],
    },
  },
  {
    version: "v0.2.0", date: "11 November 2026", title: "A new look and pages to learn more.",
    summary: "A logo, colored tool icons, a Tools menu in the header, and pages explaining how PDFolio works.",
    changes: {
      Added: [
        "Tools menu in the header with search, so every tool is one click away.",
        "About, Docs, Privacy Policy, Terms of Service, Changelog and Contact pages.",
        "A guide and frequently asked questions on the home page.",
      ],
      Improved: ["Tools are laid out in columns by task, each with a colored icon.", "New logo and a larger name in the header."],
    },
  },
  {
    version: "v0.1.0", date: "29 October 2026", title: "First release.",
    summary: "Merge, split, convert, edit and protect PDFs in a sandbox that deletes your files after an hour.",
    changes: {
      Added: [
        "Organize: merge, split, remove, extract, organize and rotate pages, and scan to PDF.",
        "Optimize: compress, repair and OCR.",
        "Convert between PDF, Word, PowerPoint, Excel, HTML, Markdown, EPUB and images.",
        "Edit: page numbers, watermark, crop, annotate and fill forms.",
        "Security: protect, unlock, sign, redact and compare.",
        "Optional AI tools: summarize, translate and Markdown with AI.",
        "File and result previews drawn in your browser, and a black or white theme.",
      ],
    },
  },
];

const KINDS: Kind[] = ["Added", "Improved", "Fixed"];

export default function Changelog() {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const q = query.trim().toLowerCase();

  const shown = RELEASES.map((r) => {
    const head = `${r.version} ${r.title} ${r.summary}`.toLowerCase().includes(q);
    const changes = Object.fromEntries(
      KINDS.filter((k) => !kind || k === kind).map((k) => [k, (r.changes[k] ?? []).filter((c) => head || c.toLowerCase().includes(q))]),
    ) as Release["changes"];
    return { ...r, changes, empty: !Object.values(changes).some((c) => c?.length) };
  }).filter((r) => !r.empty);

  const chip = (label: string, value: Kind | null) => (
    <button
      key={label}
      type="button"
      aria-pressed={kind === value}
      onClick={() => setKind(value)}
      className={`h-10 rounded-lg border px-3 text-sm ${kind === value ? "border-fg bg-fg text-bg" : "border-line hover:bg-subtle"}`}
    >
      {label}
    </button>
  );

  return (
    <>
      <Eyebrow>What's new</Eyebrow>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">Changelog</h1>
      <p className="mt-5 max-w-3xl text-lg leading-relaxed text-muted">New tools, easier ways to use them, and fixes that make your PDF tasks work better.</p>

      <div className="mt-10 flex flex-col gap-4 border-t border-line pt-8 sm:flex-row sm:items-end sm:justify-between">
        <label className="grid gap-2 text-sm sm:w-96">
          Search updates
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools, changes, or versions…"
            className="h-10 rounded-lg border border-line bg-transparent px-3 outline-none focus-visible:outline-none placeholder:text-muted focus:border-fg"
          />
        </label>
        <div className="flex flex-wrap gap-2">{chip("All changes", null)}{KINDS.map((k) => chip(k, k))}</div>
      </div>
      <p className="mt-3 text-xs text-muted">{shown.length} {shown.length === 1 ? "update" : "updates"} · Newest first</p>

      <div className="mt-8 grid gap-10 md:grid-cols-[200px_1fr]">
        <nav aria-label="On this page" className="md:sticky md:top-6 md:self-start">
          <Eyebrow>On this page</Eyebrow>
          <ul className="mt-3 border-l border-line text-sm">
            {shown.map((r) => (
              <li key={r.version}>
                <a href={`#${r.version}`} className="-ml-px block border-l border-transparent py-1.5 pl-4 text-muted hover:border-fg hover:text-fg">{r.version}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="max-w-2xl">
          {shown.map((r) => (
            <article key={r.version} id={r.version} className="mb-14 scroll-mt-6">
              <p className="flex items-center gap-3 text-xs text-muted">
                <code className="font-mono text-fg">{r.version}</code>
                {r === shown[0] && r.version === RELEASES[0].version && <span className="rounded-full bg-fg px-2 py-0.5 font-medium text-bg">Latest</span>}
                {r.date}
              </p>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight">{r.title}</h2>
              <p className="mt-3 leading-relaxed text-muted">{r.summary}</p>
              {KINDS.map((k) => !!r.changes[k]?.length && (
                <section key={k} className="mt-6">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{k}</h3>
                  <ul className="mt-3 ml-5 grid list-disc gap-2 leading-relaxed">{r.changes[k]!.map((c) => <li key={c}>{c}</li>)}</ul>
                </section>
              ))}
            </article>
          ))}
          {!shown.length && <p className="text-muted">No updates match.</p>}
        </div>
      </div>
    </>
  );
}
