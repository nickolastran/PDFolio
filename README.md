# PDFolio

65 PDF and document tools: merge, split, convert, edit, redact, protect. No accounts, no analytics,
no third-party requests. There are two ways to run it:

| | Tools | Where files go |
|---|---|---|
| **GitHub Pages** | 53, everything that can run in a browser | Nowhere. They never leave the device. |
| **Self-hosted** | All 65, adding OCR, Office conversions, PDF/A and optional AI | A sandbox on your server, deleted after an hour. Newer tools run in the browser here too. |

## Put it on GitHub Pages

1. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
2. Push to `main`, or run the **pages** workflow by hand from the **Actions** tab.

The site appears at `https://<your name>.github.io/<repository>/`. To build it yourself, run
`BASE_PATH=/PDFolio/ npm --prefix frontend run build:pages` and upload `frontend/dist-pages`.

## Self-hosted setup (Ubuntu 24.04 / WSL2)

```sh
npm run setup   # once: apt packages (needs sudo), Python venv, npm packages, test browser
npm run dev     # open http://localhost:5173 (backend on :8000, both reload on changes)
```

Other commands:

```sh
npm start       # production-style: builds the frontend, serves everything at http://localhost:8000
npm test        # backend tests (pytest) + engine tests + end-to-end tests of both sites (Playwright)
npm run audit   # pip-audit + npm audit
```

## Configuration

Every limit is an environment variable. See [.env.example](.env.example) for the full list with
defaults: file sizes and counts, page limits, job timeouts and memory, rate limits, and allowed origins.

## Tools

\* needs the self-hosted version.

| Category | Tools |
|---|---|
| Organize | Merge, Split (with a visual preview), Remove, Extract, Organize, Reverse, Duplicate, Rotate, Merge front and back scans, Scan to PDF |
| Edit | PDF editor (text, pictures, signatures, highlights, drawing, comments), Page numbers, Header and footer, Add date, Bates numbering, Watermark, Remove watermark, Annotate, Fill form, Flatten |
| Page layout | Crop, Trim white space, Resize, Add margins, Pages per sheet, Booklet |
| Convert to PDF | Images, Text, Markdown, HTML, Word\*, PowerPoint\*, Excel\*, and any-to-any documents\* |
| Convert from PDF | JPG, PNG, WebP, Text, Markdown, HTML, Screenshot, Extract images, Extract attachments, Word\*, PowerPoint\*, Excel\*, PDF/A\* |
| Optimize | Compress, Repair, OCR\* |
| Security | Protect (AES-256), Unlock, Change password, Restrict permissions, Sign, Redact (verified), Remove metadata, Compare |
| View and inspect | Viewer with search, Presentation mode, Inspect (sizes, words, fonts, colors, attachments), Edit metadata |
| Intelligence | Summarize\*, Translate\*, Markdown with AI\* (optional, see below) |

Tools that change how pages look show a live preview while you set the options, and when a job
finishes you can preview the result and rename it before downloading. Previews are rendered in your
browser with pdf.js, so they never leave your computer.

## How it works

```
browser ─► FastAPI (backend/app/main.py)
             ├─ checks file types by content, sizes, session ownership
             ├─ stores uploads as random names in backend/data/<job id>/in/
             ├─ runs each job in bubblewrap (backend/app/sandbox.py):
             │  no network, sees only its own job folder, memory/CPU/time limits
             └─ deletes the uploads as soon as the job ends; the result is deleted
                after download (if chosen) or after 1 hour
```

- `backend/app/tools.py` lists every tool and its options.
- `backend/app/ops/` holds the code for each tool.
- `frontend/src/tools.ts` holds the matching names, directions and icons for the UI.
- `frontend/src/engine/` holds the browser tools. They use [MuPDF](https://mupdf.com) compiled to
  WebAssembly, in a Web Worker. A tool runs here when the server doesn't have it.

### Redaction

Redact deletes the text, pixels and drawings under each mark, plus the other places a PDF keeps
copies: comments, form values, bookmarks, links, metadata, screen-reader text, attachments and hidden
layers. It then reopens the saved file and checks. If a word is still there, or was never found, you
get an error instead of a file. Words in a scan are part of a picture, so draw boxes over those.
The two versions (`backend/app/ops/secure.py`, `frontend/src/engine/redact.ts`) have matching tests.

## Optional AI tools

Set `AI_ENABLED=true` and `ANTHROPIC_API_KEY=...` to turn on Summarize, Translate and Markdown
with AI. These send the PDF's text to Anthropic's API, and users must agree to that each time.
They use `claude-opus-5-5` by default (`AI_MODEL` to change it).

## Optional: newer pandoc

Ubuntu 24.04 ships pandoc 3.1.3. To use the official release instead (newer, and able to write
DOCX/ODT/EPUB under `--sandbox`), download a release `.deb` from
https://github.com/jgm/pandoc/releases, check its SHA-256 against the release page, and install
it with `sudo apt install ./pandoc-<version>-1-amd64.deb`.

## Putting it online

When you host this publicly, put [Caddy](https://caddyserver.com) in front of it. Caddy fetches and
renews the HTTPS certificate on its own. A `Caddyfile` with:

```
your-domain.com {
    reverse_proxy 127.0.0.1:8000
}
```

Then start the app with `ALLOWED_ORIGINS=https://your-domain.com` and run uvicorn with
`--proxy-headers --forwarded-allow-ips 127.0.0.1` so rate limiting sees real client IPs.
HSTS is sent automatically once requests arrive over HTTPS.

**License note:** PyMuPDF and MuPDF are AGPL-licensed. If you run this as a public service or publish the GitHub Pages site, the AGPL
requires you to offer the source code of your version to its users.

## Author

Made by Nickolas Tran: [GitHub](https://github.com/nickolastran) ·
[LinkedIn](https://www.linkedin.com/in/nickolas-tran/) · [Website](https://nickolastran.vercel.app/)
