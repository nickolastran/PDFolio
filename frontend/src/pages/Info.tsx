import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { SOURCE, STATIC, type ToolList } from "../api";

type Section = { id: string; title: string; body: ReactNode };

export const Eyebrow = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold uppercase tracking-widest text-muted">{children}</p>
);

/** Title block, then an "On this page" list beside the sections. */
export function DocPage({ eyebrow, title, intro, sections }: { eyebrow: string; title: string; intro: ReactNode; sections: Section[] }) {
  return (
    <>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1 className="mt-3 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">{title}</h1>
      <p className="mt-5 max-w-3xl text-lg leading-relaxed text-muted">{intro}</p>
      <div className="mt-10 grid gap-10 border-t border-line pt-10 md:grid-cols-[200px_1fr]">
        <nav aria-label="On this page" className="md:sticky md:top-6 md:self-start">
          <Eyebrow>On this page</Eyebrow>
          <ul className="mt-3 border-l border-line text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="-ml-px block border-l border-transparent py-1.5 pl-4 text-muted hover:border-fg hover:text-fg">{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="max-w-2xl">
          {sections.map((s) => (
            <section key={s.id} id={s.id} className="mb-12 scroll-mt-6">
              <h2 className="text-xl font-semibold tracking-tight">{s.title}</h2>
              <div className="mt-3 grid gap-3 leading-relaxed text-muted [&_a]:text-fg [&_a]:underline [&_a]:underline-offset-2 [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_strong]:text-fg">{s.body}</div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

export const About = () => (
  <DocPage
    eyebrow="About PDFolio"
    title="PDF tools without the clutter"
    intro="PDFolio is a free set of tools for merging, compressing, converting, editing and signing documents. No accounts, no ads, no tracking."
    sections={[
      { id: "why", title: "Why I built it", body: <p>Most online PDF tools want an account, show ads, or keep your files longer than they need to. PDFolio does the job {STATIC ? "on your own device" : "and deletes your files"}.</p> },
      { id: "how", title: "How the tools work", body: (
        <ol className="grid gap-2">
          <li><strong>You open a tool</strong> and add your files.</li>
          {STATIC ? <>
            <li><strong>Your browser runs the job</strong> with a PDF engine this site downloads once. Nothing is uploaded.</li>
            <li><strong>You download the result.</strong> Closing the tab clears everything.</li>
          </> : <>
            <li><strong>Many tools run in your browser,</strong> so the file never leaves your device. The tool's page says so.</li>
            <li><strong>For the rest, the server runs the job</strong> in a sandbox with no network access that can only see that job's files, and deletes your uploads as soon as it ends.</li>
            <li><strong>You download the result.</strong> Results on the server are deleted after download (if you choose) or after one hour.</li>
          </>}
        </ol>
      ) },
      { id: "included", title: "What's included", body: <p>Organize, edit, lay out, convert to and from PDF, optimize, sign, protect, redact, compare and inspect. <Link to="/">See every tool</Link>.</p> },
      ...(STATIC ? [] : [{ id: "ai", title: "The optional AI tools", body: <p>Summarize, Translate and Markdown with AI send the PDF's text to Anthropic, only after you agree to it each time. They're off unless the server owner turns them on.</p> }]),
      { id: "more", title: "Learn more", body: <p>Read the <Link to="/privacy">Privacy Policy</Link>, the <Link to="/docs">Docs</Link> or the <Link to="/changelog">Changelog</Link>, or <Link to="/contact">get in touch</Link>.</p> },
    ]}
  />
);

const ServerPrivacy = () => (
  <DocPage
    eyebrow="Legal"
    title="Privacy Policy"
    intro="Short version: your files are processed and then deleted. There are no accounts, no analytics and no third-party requests."
    sections={[
      { id: "files", title: "Your files", body: (
        <ul className="grid gap-2">
          <li>Tools that run in your browser never send your files anywhere. Their pages say so. The rest of this list is about the other tools.</li>
          <li>Uploads are stored under random names and only your browser session can reach them.</li>
          <li>Each job runs in a sandbox with no network access that sees only its own files.</li>
          <li>Uploads, and any password you typed, are deleted as soon as the job ends.</li>
          <li>Results are deleted after download (if you choose) or after one hour, whichever comes first.</li>
          <li>Previews are drawn in your browser and never sent anywhere.</li>
        </ul>
      ) },
      { id: "collect", title: "What we collect", body: <p>A random session cookie that ties your jobs to your browser. Nothing else: no accounts, no access logs, no file names or contents in logs, no analytics. Fonts are served from this site, so no other site sees your visit.</p> },
      { id: "ai", title: "AI tools", body: <p>If the AI tools are turned on and you choose to use one, the PDF's extracted text is sent to Anthropic's API to produce the result. Anthropic's own privacy policy applies to that text.</p> },
      { id: "changes", title: "Changes", body: <p>Changes to this policy are listed in the <Link to="/changelog">Changelog</Link>.</p> },
    ]}
  />
);

const BrowserPrivacy = () => (
  <DocPage
    eyebrow="Legal"
    title="Privacy Policy"
    intro="Short version: your files never leave your device. There are no accounts, no cookies and no analytics."
    sections={[
      { id: "files", title: "Your files", body: <p>Every tool runs inside your browser. Files, passwords and results are never uploaded, and closing the tab clears them. This site also tells your browser to block connections to anywhere else.</p> },
      { id: "collect", title: "What we collect", body: <p>Nothing. Your light or dark theme choice is remembered in your own browser. The site is hosted on GitHub Pages, and GitHub may log visitor IP addresses for security. See <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" target="_blank" rel="noreferrer">GitHub's privacy statement</a>.</p> },
      { id: "changes", title: "Changes", body: <p>Changes to this policy are listed in the <Link to="/changelog">Changelog</Link>.</p> },
    ]}
  />
);
export const Privacy = STATIC ? BrowserPrivacy : ServerPrivacy;

export const Terms = () => (
  <DocPage
    eyebrow="Legal"
    title="Terms of Service"
    intro="By using PDFolio you agree to these terms."
    sections={[
      { id: "use", title: "Using PDFolio", body: <p>PDFolio is free to use. Only use files you have the right to process, and don't use it to break the law or to overload the service.{!STATIC && " Rate limits apply."}</p> },
      { id: "files", title: "Your files", body: <p>You keep all rights to your files. {STATIC ? "They stay on your device." : "They're used only to run the job you asked for and are deleted as described in the Privacy Policy."} See the <Link to="/privacy">Privacy Policy</Link>.</p> },
      { id: "warranty", title: "No warranty", body: <p>PDFolio is provided as is, without warranty of any kind. Check results before relying on them, especially redactions, conversions and signatures. Keep your own copy of the originals.</p> },
      { id: "liability", title: "Liability", body: <p>To the extent the law allows, PDFolio's author isn't liable for any loss arising from use of the service.</p> },
    ]}
  />
);

export const Docs = ({ server }: { server: ToolList | null }) => {
  const l = server?.limits;
  return (
    <DocPage
      eyebrow="Docs"
      title="How to use PDFolio"
      intro="Everything you need to know to get a job done."
      sections={[
        { id: "start", title: "Getting started", body: <ol className="grid gap-2"><li>Pick a tool from the <Link to="/">home page</Link> or the Tools menu. Press <kbd className="font-mono">/</kbd> on the home page to search.</li><li>Drop files onto the page or click to choose them. Drag to reorder when order matters.</li><li>Follow the three steps at the top of the page. Where a tool changes how pages look, a live preview shows the result as you change the options.</li><li>Preview the result, rename it if you like, and download.</li></ol> },
        { id: "limits", title: "Limits", body: <p>{l?.file_mb ? `Up to ${l.files} files per job, ${l.file_mb} MB per file and ${l.total_mb} MB per job.` : "There are limits on file count and size per job."} Files are checked by their contents, so renaming a file won't change what a tool accepts.</p> },
        { id: "pages", title: "Working with pages", body: <p>Organize, Remove, Extract, Rotate and Duplicate show every page as a thumbnail. Click pages to select them, or type numbers such as 2-4, 9. In Organize, drag to reorder and use the buttons to rotate, duplicate or add blank pages. In Split, click the scissors between two pages to cut there: each color is one file.</p> },
        { id: "security", title: "Passwords, signing and redaction", body: <><p>Protect uses AES-256. Unlock uses only the password you type.</p>
          <p>Redact deletes the text, images and drawings under each mark, along with hidden copies: comments, form values, bookmarks, links, metadata, screen-reader text, attachments and hidden layers. It then reopens the saved file to check, and gives you nothing if a word is still there or was never found. Comments and form fields near a mark are removed or flattened. A scan is a picture, so its words can't be searched: draw boxes over them. Always look through the result before you share it.</p></> },
        ...(STATIC ? [{ id: "more", title: "More tools", body: <p>OCR, PDF/A and Office conversions need programs that can't run in a browser. You can run them for free on your own computer with the <a href={SOURCE} target="_blank" rel="noreferrer">self-hosted version</a>.</p> }] : [{ id: "ai", title: "AI tools", body: <p>When enabled, Summarize, Translate and Markdown with AI send the PDF's text to Anthropic after you agree. The result downloads as a Markdown file.</p> }]),
      ]}
    />
  );
};

const CONTACTS = [
  { label: "LinkedIn", href: "https://www.linkedin.com/in/nickolas-tran/" },
  { label: "Website", href: "https://nickolastran.vercel.app/" },
];

export const Contact = () => (
  <DocPage
    eyebrow="Contact"
    title="Get in touch"
    intro="Found a bug, want a tool added, or have a question? Send a message."
    sections={[
      { id: "reach", title: "Reach me", body: (
        <ul className="grid gap-2">
          {CONTACTS.map((c) => (
            <li key={c.label}><a href={c.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">{c.label} <ExternalLink size={13} aria-hidden /></a></li>
          ))}
        </ul>
      ) },
      { id: "files", title: "Please don't send files", body: <p>If a file doesn't work, describe the problem instead of sending the file, especially if it contains personal information.</p> },
    ]}
  />
);
