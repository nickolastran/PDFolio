import {
  AlignCenterVertical, Archive, ArrowDownUp, BookOpen, CalendarDays, Camera, ClipboardList, Code, Combine, CopyPlus, Eraser, FileImage, Grid2x2, KeyRound,
  Layers2, MonitorPlay, PanelTop, Paperclip, PenLine, Scaling, ShieldBan, ShieldCheck, SquareDashed, Tag, Tags, Eye, Crop, EyeOff, FileMinus, FileOutput, FileSpreadsheet, FileText, FileType,
  GitCompare, Hash, Image, Images, Languages, LayoutGrid, ListCollapse, ListOrdered, Lock, LockOpen,
  MessageSquareText, Minimize2, Presentation, RotateCw, ScanLine, ScanText, Signature, Split, Stamp,
  Table, TextCursorInput, Wrench, type LucideIcon,
} from "lucide-react";

// local: shown but not sent (e.g. "confirm password"); matches: must equal another field.
type FieldBase = { key: string; label: string; showIf?: [string, string]; local?: boolean; matches?: string; help?: string };
export type Field = FieldBase & (
  | { type: "select"; choices: [string, string][]; default: string }
  | { type: "number"; min: number; max: number; default: number }
  | { type: "text" | "password"; placeholder?: string; default: string }
  | { type: "date"; default: string }
  | { type: "checkbox"; default: boolean }
  | { type: "target"; default: string } // conversion target, limited to what the file can become
);

// files: a list of files; pages: a thumbnail grid of every page.
export type PageMode = "organize" | "remove" | "extract" | "rotate" | "duplicate";

export type Tool = {
  id: string;
  name: string;
  description: string;
  category: Category;
  icon: LucideIcon;
  accept: string; // hint for the file picker only; the server checks file contents
  pages?: PageMode;
  place?: "sign" | "annotate" | "redact" | "edit" | "screenshot"; // draw areas on pages
  form?: boolean; // fill the PDF's own form fields
  ai?: boolean; // sends the PDF's text to a third-party AI API
  fields?: Field[];
  how: string; // step 2 of the directions: what to do once the file is in
  browser?: boolean; // can run in the browser (frontend/src/engine). Without it, the tool needs the server.
  files?: [min: number, max: number]; // for browser tools; defaults to one file
  preview?: boolean; // show the finished pages live while options change
  view?: "read" | "present" | "inspect"; // shows something instead of making a file
  paste?: string; // text can be typed in too; the extension it is saved with
};

const pageSize = (d: string): Field[] => [
  { key: "page_size", label: "Page size", type: "select", default: d, choices: [["fit", "Same as image"], ["a4", "A4"], ["letter", "US Letter"]] },
  { key: "margin", label: "Margin", type: "select", default: "none", choices: [["none", "None"], ["small", "Small"], ["large", "Large"]] },
];

export const CATEGORIES = [
  "Organize", "Edit", "Page layout", "Convert to PDF", "Convert from PDF", "Optimize", "Security", "View and inspect", "Intelligence",
] as const;
export type Category = (typeof CATEGORIES)[number];

const PDF = ".pdf,application/pdf";
const IMG = ".jpg,.jpeg,.png,image/jpeg,image/png";

const paper = (d: string, more = false): Field => ({ key: "page_size", label: more ? "New page size" : "Paper", type: "select", default: d,
  choices: [["a4", "A4"], ["letter", "US Letter"], ...(more ? [["a3", "A3"], ["a5", "A5"], ["legal", "US Legal"]] as [string, string][] : [])] });
const side = (key: string, d: number): Field => ({ key, label: `${key[0].toUpperCase()}${key.slice(1)} (mm)`, type: "number", default: d, min: 0, max: 500 });
const POSITIONS: [string, string][] = [["bottom-center", "Bottom center"], ["bottom-left", "Bottom left"], ["bottom-right", "Bottom right"], ["top-center", "Top center"], ["top-left", "Top left"], ["top-right", "Top right"]];
const position = (d: string): Field => ({ key: "position", label: "Position", type: "select", default: d, choices: POSITIONS });
const textSize: Field = { key: "size", label: "Text size", type: "number", default: 10, min: 6, max: 36 };
const dpi: Field = { key: "dpi", label: "Image quality", type: "select", default: "150", choices: [["72", "Screen (72 dpi)"], ["150", "Standard (150 dpi)"], ["300", "Print (300 dpi)"]] };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export const TOOLS: Tool[] = [
  { id: "merge", name: "Merge PDF", description: "Combine PDFs in the order you set.", how: "Drag the files into the order you want. The preview shows the finished PDF.", browser: true, files: [2, 20], preview: true, category: "Organize", icon: Combine, accept: PDF },
  { id: "split", name: "Split PDF", description: "Cut one PDF into several files.", how: "Click the scissors between two pages to cut there, or type page ranges. Each colored group becomes its own file.", browser: true, category: "Organize", icon: Split, accept: PDF,
    fields: [
      { key: "mode", label: "How to split", type: "select", default: "ranges", choices: [["ranges", "Where I choose"], ["every", "Every few pages"], ["each", "Every page on its own"]] },
      { key: "ranges", label: "Page ranges", type: "text", default: "", placeholder: "1-3, 4-7, 8-end", help: "One file per range, separated by commas. “end” means the last page.", showIf: ["mode", "ranges"] },
      { key: "every", label: "Pages per file", type: "number", default: 2, min: 1, max: 2000, showIf: ["mode", "every"] },
    ] },
  { id: "remove", name: "Remove pages", description: "Pick pages to delete.", how: "Click the pages you want to delete, or type their numbers.", browser: true, category: "Organize", icon: FileMinus, accept: PDF, pages: "remove" },
  { id: "extract", name: "Extract pages", description: "Pick pages to keep as a new PDF.", how: "Click the pages you want to keep, or type their numbers.", browser: true, category: "Organize", icon: FileOutput, accept: PDF, pages: "extract" },
  { id: "organize", name: "Organize PDF", description: "Reorder, rotate, duplicate and insert blank pages.", how: "Drag pages into order. Use the buttons under a page to turn, copy or delete it.", browser: true, files: [1, 20], category: "Organize", icon: LayoutGrid, accept: PDF, pages: "organize" },
  { id: "reverse", name: "Reverse pages", description: "Flip the page order, last page first.", how: "Nothing to set. The preview shows the new order.", browser: true, preview: true, category: "Organize", icon: ArrowDownUp, accept: PDF },
  { id: "duplicate", name: "Duplicate pages", description: "Make a copy of the pages you pick.", how: "Click the pages to copy, or type their numbers. Each copy goes right after the original.", browser: true, category: "Organize", icon: CopyPlus, accept: PDF, pages: "duplicate" },
  { id: "interleave", name: "Merge front and back scans", description: "Combine two scans: front 1, back 1, front 2, back 2.", how: "Add the front sides first, then the back sides. The preview shows the combined order.", browser: true, files: [2, 2], preview: true, category: "Organize", icon: Layers2, accept: PDF,
    fields: [{ key: "reverse", label: "The backs were scanned last page first", type: "checkbox", default: true, help: "Usually true if you flipped the whole stack over." }] },
  { id: "rotate", name: "Rotate PDF", description: "Rotate all or selected pages.", how: "Turn every page with Left or Right, or click some pages first to turn only those.", browser: true, category: "Organize", icon: RotateCw, accept: PDF, pages: "rotate",
    fields: [{ key: "orientation", label: "Page orientation", type: "select", default: "keep", choices: [["keep", "Keep"], ["portrait", "Portrait"], ["landscape", "Landscape"]] }] },
  { id: "scan", name: "Scan to PDF", description: "Combine photos of pages into one PDF.", how: "Put the photos in order. Each one becomes a page.", browser: true, files: [1, 20], preview: true, category: "Organize", icon: ScanLine, accept: IMG, fields: pageSize("a4") },

  { id: "compress", name: "Compress PDF", description: "Make the file smaller.", how: "Choose how small to make it. Medium suits most files.", browser: true, category: "Optimize", icon: Minimize2, accept: PDF,
    fields: [{ key: "level", label: "Compression", type: "select", default: "medium", choices: [["low", "Low, best quality"], ["medium", "Medium"], ["high", "High, smallest file"]] }] },
  { id: "repair", name: "Repair PDF", description: "Fix a damaged PDF.", how: "Nothing to set. Start when you are ready.", browser: true, category: "Optimize", icon: Wrench, accept: PDF },
  { id: "ocr", name: "OCR PDF", description: "Make scanned text searchable.", how: "Nothing to set for a normal scan. Start when you are ready.", category: "Optimize", icon: ScanText, accept: PDF,
    fields: [{ key: "redo", label: "Redo pages that already have text", type: "checkbox", default: false, help: "Only needed when the existing text is wrong." }] },

  { id: "jpg-to-pdf", name: "JPG to PDF", description: "Images to a PDF.", how: "Put the images in order. Each one becomes a page.", browser: true, files: [1, 20], preview: true, category: "Convert to PDF", icon: Image, accept: IMG, fields: pageSize("fit") },
  { id: "word-to-pdf", name: "Word to PDF", description: "DOCX, ODT or RTF to PDF.", how: "Nothing to set. Start when you are ready.", category: "Convert to PDF", icon: FileText, accept: ".docx,.odt,.rtf" },
  { id: "pptx-to-pdf", name: "PowerPoint to PDF", description: "PPTX slides to PDF.", how: "Nothing to set. Each slide becomes a page.", category: "Convert to PDF", icon: Presentation, accept: ".pptx" },
  { id: "xlsx-to-pdf", name: "Excel to PDF", description: "XLSX sheets to PDF.", how: "Nothing to set. Start when you are ready.", category: "Convert to PDF", icon: FileSpreadsheet, accept: ".xlsx" },
  { id: "html-to-pdf", name: "HTML to PDF", description: "An HTML file or zipped site to PDF.", how: "Nothing to set. Start when you are ready.", browser: true, preview: true, category: "Convert to PDF", icon: Code, accept: ".html,.htm,.zip" },
  { id: "text-to-pdf", name: "Text to PDF", description: "Plain text to a clean PDF.", how: "Choose a page size and text size. The preview updates as you change things.", browser: true, preview: true, paste: ".txt", category: "Convert to PDF", icon: FileType, accept: ".txt,text/plain",
    fields: [paper("a4"), { key: "size", label: "Text size", type: "number", default: 11, min: 6, max: 36 }] },
  { id: "markdown-to-pdf", name: "Markdown to PDF", description: "Markdown to a styled PDF.", how: "Choose a page size and text size. The preview updates as you change things.", browser: true, preview: true, paste: ".md", category: "Convert to PDF", icon: Hash, accept: ".md,.markdown,.txt,text/markdown",
    fields: [paper("a4"), { key: "size", label: "Text size", type: "number", default: 11, min: 6, max: 36 }] },
  { id: "convert", name: "Convert document", description: "Between DOCX, ODT, RTF, TXT, MD, HTML, EPUB and PDF.", how: "Choose the format you want to end up with.", category: "Convert to PDF", icon: FileType, accept: ".docx,.odt,.rtf,.txt,.md,.html,.htm,.zip,.epub,.pdf,.pptx,.xlsx,.jpg,.jpeg,.png",
    fields: [{ key: "to", label: "Convert to", type: "target", default: "" }] },

  { id: "pdf-to-jpg", name: "PDF to JPG", description: "Each page as an image.", how: "Choose the picture quality. You get one picture per page.", browser: true, category: "Convert from PDF", icon: Images, accept: PDF,
    fields: [dpi] },
  { id: "pdf-to-png", name: "PDF to PNG", description: "Each page as a sharp, lossless image.", how: "Choose the picture quality. You get one picture per page.", browser: true, category: "Convert from PDF", icon: Images, accept: PDF, fields: [dpi] },
  { id: "pdf-to-webp", name: "PDF to WebP", description: "Each page as a small image for the web.", how: "Choose the picture quality. You get one picture per page.", browser: true, category: "Convert from PDF", icon: Images, accept: PDF, fields: [dpi] },
  { id: "pdf-to-text", name: "PDF to text", description: "Just the words, as a text file.", how: "Nothing to set. Start when you are ready.", browser: true, category: "Convert from PDF", icon: FileText, accept: PDF },
  { id: "pdf-to-html", name: "PDF to HTML", description: "Headings and paragraphs as a web page.", how: "Nothing to set. Start when you are ready.", browser: true, category: "Convert from PDF", icon: Code, accept: PDF },
  { id: "extract-images", name: "Extract images", description: "Save the pictures inside a PDF.", how: "Nothing to set. You get every picture in one zip file.", browser: true, category: "Convert from PDF", icon: FileImage, accept: PDF },
  { id: "screenshot", name: "PDF screenshot", description: "Save part of a page as a sharp PNG.", how: "Drag a box around the part you want.", browser: true, category: "Convert from PDF", icon: Camera, accept: PDF, place: "screenshot", fields: [dpi] },
  { id: "attachments", name: "Extract attachments", description: "Save files attached inside a PDF.", how: "Nothing to set. You get every attached file in one zip file.", browser: true, category: "Convert from PDF", icon: Paperclip, accept: PDF },
  { id: "pdf-to-word", name: "PDF to Word", description: "Editable DOCX.", how: "Nothing to set. Start when you are ready.", category: "Convert from PDF", icon: FileText, accept: PDF },
  { id: "pdf-to-pptx", name: "PDF to PowerPoint", description: "One slide per page.", how: "Nothing to set. Start when you are ready.", category: "Convert from PDF", icon: Presentation, accept: PDF },
  { id: "pdf-to-xlsx", name: "PDF to Excel", description: "Tables to spreadsheet sheets.", how: "Nothing to set. Works best on PDFs with clear tables.", category: "Convert from PDF", icon: Table, accept: PDF },
  { id: "pdf-to-pdfa", name: "PDF to PDF/A", description: "Archival format.", how: "Nothing to set. Start when you are ready.", category: "Convert from PDF", icon: Archive, accept: PDF },
  { id: "pdf-to-md", name: "PDF to Markdown", description: "Text and headings as Markdown.", how: "Nothing to set. Start when you are ready.", browser: true, category: "Convert from PDF", icon: Hash, accept: PDF },

  { id: "editor", name: "PDF editor", description: "Add text, pictures, signatures, highlights, drawings and comments.", how: "Pick something to add, then click or drag on the page. Drag it again to move it.", browser: true, category: "Edit", icon: PenLine, accept: PDF, place: "edit" },
  { id: "page-numbers", name: "Page numbers", description: "Position, format and start number.", how: "Choose where the numbers go. The preview updates as you change things.", browser: true, preview: true, category: "Edit", icon: ListOrdered, accept: PDF,
    fields: [
      position("bottom-center"),
      { key: "format", label: "Format", type: "select", default: "n", choices: [["n", "1"], ["page_n", "Page 1"], ["n_of_total", "1 of 9"], ["page_n_of_total", "Page 1 of 9"]] },
      { key: "start", label: "First number", type: "number", default: 1, min: 0, max: 100000, help: "The number printed on the first page." },
      textSize,
    ] },
  { id: "header-footer", name: "Header and footer", description: "Text at the top and bottom of every page.", how: "Type what goes in each corner. The preview updates as you type.", browser: true, preview: true, category: "Edit", icon: PanelTop, accept: PDF,
    fields: [
      { key: "top-left", label: "Top left", type: "text", default: "", placeholder: "{file}", help: "You can use {n} page number, {total} page count, {date} today, {file} file name." },
      { key: "top-center", label: "Top center", type: "text", default: "" }, { key: "top-right", label: "Top right", type: "text", default: "{date}" },
      { key: "bottom-left", label: "Bottom left", type: "text", default: "{file}" }, { key: "bottom-center", label: "Bottom center", type: "text", default: "" },
      { key: "bottom-right", label: "Bottom right", type: "text", default: "{n} / {total}" }, textSize,
    ] },
  { id: "add-date", name: "Add date", description: "Stamp a date on every page.", how: "Pick the date and where it goes. The preview updates as you change things.", browser: true, preview: true, category: "Edit", icon: CalendarDays, accept: PDF,
    fields: [
      { key: "date", label: "Date", type: "date", default: today() },
      { key: "format", label: "Looks like", type: "select", default: "long", choices: [["long", "4 March 2026"], ["us", "03/04/2026 (US)"], ["eu", "04/03/2026"], ["iso", "2026-03-04"]] },
      position("top-right"), textSize,
    ] },
  { id: "bates", name: "Bates numbering", description: "Legal numbering such as ACME-000001.", how: "Set the prefix and first number. The preview updates as you change things.", browser: true, preview: true, category: "Edit", icon: Tags, accept: PDF,
    fields: [
      { key: "prefix", label: "Prefix", type: "text", default: "ACME-" }, { key: "digits", label: "Digits", type: "number", default: 6, min: 1, max: 12 },
      { key: "start", label: "First number", type: "number", default: 1, min: 0, max: 1000000, help: "To continue from another file, use its last number plus one." },
      position("bottom-right"), textSize,
    ] },
  { id: "watermark", name: "Watermark", description: "Text or image, with opacity and rotation.", how: "Type the text or add an image. The preview updates as you change things.", browser: true, files: [1, 2], preview: true, category: "Edit", icon: Stamp, accept: `${PDF},${IMG}`,
    fields: [
      { key: "mode", label: "Watermark", type: "select", default: "text", choices: [["text", "Text"], ["image", "Image (add it as a second file)"]] },
      { key: "text", label: "Text", type: "text", default: "CONFIDENTIAL", showIf: ["mode", "text"] },
      { key: "opacity", label: "Opacity (%)", type: "number", default: 30, min: 5, max: 100 },
      { key: "rotation", label: "Rotation (degrees)", type: "number", default: 45, min: -180, max: 180 },
      { key: "size", label: "Size (% of page)", type: "number", default: 50, min: 5, max: 100 },
    ] },
  { id: "remove-watermark", name: "Remove watermark", description: "Remove watermarks added as a separate layer or stamp.", how: "Nothing to set. The preview shows the pages without it.", browser: true, preview: true, category: "Edit", icon: Eraser, accept: PDF },
  { id: "crop", name: "Crop PDF", description: "Trim page margins.", how: "Set how much to trim from each side. The preview shows what is left.", browser: true, preview: true, category: "Page layout", icon: Crop, accept: PDF,
    fields: [side("top", 10), side("right", 10), side("bottom", 10), side("left", 10)] },
  { id: "auto-crop", name: "Trim white space", description: "Find and cut the empty edges of each page.", how: "Set how much space to leave around the content. The preview shows what is left.", browser: true, preview: true, category: "Page layout", icon: Crop, accept: PDF,
    fields: [{ key: "pad", label: "Space to leave (mm)", type: "number", default: 5, min: 0, max: 50 }] },
  { id: "resize", name: "Resize pages", description: "Scale pages to A4, Letter and more.", how: "Choose the new page size. The preview updates as you change it.", browser: true, preview: true, category: "Page layout", icon: Scaling, accept: PDF, fields: [paper("a4", true)] },
  { id: "margins", name: "Add margins", description: "White space around pages, for binding or notes.", how: "Set the space to add to each side. The preview updates as you change it.", browser: true, preview: true, category: "Page layout", icon: SquareDashed, accept: PDF,
    fields: [side("top", 10), side("right", 10), side("bottom", 10), side("left", 20)] },
  { id: "n-up", name: "Pages per sheet", description: "Fit 2, 4, 6, 9 or 16 pages on each sheet.", how: "Choose how many pages go on a sheet. The preview shows each printed sheet.", browser: true, preview: true, category: "Page layout", icon: Grid2x2, accept: PDF,
    fields: [{ key: "per_sheet", label: "Pages on each sheet", type: "select", default: "2", choices: ["2", "4", "6", "9", "16"].map((n) => [n, n]) }, paper("a4"), { key: "borders", label: "Draw a line around each page", type: "checkbox", default: false }] },
  { id: "booklet", name: "Booklet", description: "Reorder pages to print and fold into a booklet.", how: "Choose your paper. Print double-sided, flip on the short edge, then fold.", browser: true, preview: true, category: "Page layout", icon: BookOpen, accept: PDF, fields: [paper("a4")] },
  { id: "annotate", name: "Annotate PDF", description: "Add text notes to pages.", how: "Drag a box where the text should go, then type in it.", browser: true, category: "Edit", icon: MessageSquareText, accept: PDF, place: "annotate" },
  { id: "fill-form", name: "Fill form", description: "Fill in an existing PDF form.", how: "Fill in the fields below.", browser: true, category: "Edit", icon: TextCursorInput, accept: PDF, form: true },
  { id: "flatten", name: "Flatten PDF", description: "Lock in filled form fields so they can't be changed.", how: "Choose whether comments are locked in too.", browser: true, preview: true, category: "Edit", icon: AlignCenterVertical, accept: PDF,
    fields: [{ key: "annots", label: "Also lock in comments and highlights", type: "checkbox", default: true }] },

  { id: "protect", name: "Protect PDF", description: "Add a password (AES-256).", how: "Choose a password. You will need it every time you open the file, and it cannot be recovered.", browser: true, category: "Security", icon: Lock, accept: PDF,
    fields: [
      { key: "password", label: "Password (6 characters or more)", type: "password", default: "" },
      { key: "confirm", label: "Repeat password", type: "password", default: "", local: true, matches: "password" },
    ] },
  { id: "unlock", name: "Unlock PDF", description: "Remove a password you know, or printing and copying limits.", how: "Type the password you use to open the file.", browser: true, category: "Security", icon: LockOpen, accept: PDF,
    fields: [{ key: "password", label: "Password", type: "password", default: "", help: "PDFolio never guesses passwords." }] },
  { id: "change-password", name: "Change password", description: "Replace a PDF's password.", how: "Type the current password, then the new one twice.", browser: true, category: "Security", icon: KeyRound, accept: PDF,
    fields: [
      { key: "current", label: "Current password", type: "password", default: "" }, { key: "password", label: "New password (6 characters or more)", type: "password", default: "" },
      { key: "confirm", label: "Repeat new password", type: "password", default: "", local: true, matches: "password" },
    ] },
  { id: "restrict", name: "Restrict permissions", description: "Ask PDF apps to block printing, copying or editing.", how: "Tick what readers may still do. Anyone can open the file without a password.", browser: true, category: "Security", icon: ShieldBan, accept: PDF,
    fields: [
      { key: "print", label: "Allow printing", type: "checkbox", default: true }, { key: "copy", label: "Allow copying text", type: "checkbox", default: false },
      { key: "edit", label: "Allow editing and commenting", type: "checkbox", default: false, help: "PDF apps choose whether to respect these limits, so don't rely on them for secrets. Use Protect PDF for that." },
    ] },
  { id: "sign", name: "Sign PDF", description: "Draw, type or upload a signature.", how: "Make your signature, then click on the page to place it.", browser: true, files: [2, 2], category: "Security", icon: Signature, accept: PDF, place: "sign" },
  { id: "redact", name: "Redact PDF", description: "Permanently delete words, pictures or areas. Not just black boxes.", how: "List words to remove, or drag a box over anything on the page. Everything marked black is deleted for good.", browser: true, category: "Security", icon: EyeOff, accept: PDF, place: "redact" },
  { id: "remove-metadata", name: "Remove metadata", description: "Strip the author, software and other hidden details.", how: "Nothing to set. Start when you are ready.", browser: true, category: "Security", icon: ShieldCheck, accept: PDF },
  { id: "compare", name: "Compare PDF", description: "Show differences between two PDFs.", how: "Add the older file first, then the newer one.", browser: true, files: [2, 2], category: "Security", icon: GitCompare, accept: PDF },

  { id: "viewer", name: "PDF viewer", description: "Read a PDF with zoom and search.", how: "Scroll to read. Use the bar at the top to zoom and search.", browser: true, view: "read", category: "View and inspect", icon: Eye, accept: PDF },
  { id: "present", name: "Presentation mode", description: "Show a PDF full screen, like slides.", how: "Press Start, then use the arrow keys. Escape ends the show.", browser: true, view: "present", category: "View and inspect", icon: MonitorPlay, accept: PDF },
  { id: "inspect", name: "Inspect PDF", description: "Page count and sizes, word count, fonts, colors, version, attachments and what takes up space.", how: "Everything about the file is listed below.", browser: true, view: "inspect", category: "View and inspect", icon: ClipboardList, accept: PDF },
  { id: "metadata", name: "Edit metadata", description: "Change the title, author, subject and keywords.", how: "Change the details. Clear a box to remove that detail.", browser: true, category: "View and inspect", icon: Tag, accept: PDF,
    fields: [{ key: "title", label: "Title", type: "text", default: "" }, { key: "author", label: "Author", type: "text", default: "" }, { key: "subject", label: "Subject", type: "text", default: "" }, { key: "keywords", label: "Keywords", type: "text", default: "" }] },

  { id: "summarize", name: "Summarize", description: "Short summary of a PDF.", how: "Choose a length and agree to send the text to Anthropic.", category: "Intelligence", icon: ListCollapse, accept: PDF, ai: true,
    fields: [{ key: "length", label: "Length", type: "select", default: "medium", choices: [["short", "Short (bullet points)"], ["medium", "Medium"], ["long", "Long, with headings"]] }] },
  { id: "translate", name: "Translate", description: "Translate the text of a PDF.", how: "Type a language and agree to send the text to Anthropic.", category: "Intelligence", icon: Languages, accept: PDF, ai: true,
    fields: [{ key: "language", label: "Translate to", type: "text", default: "", placeholder: "e.g. Spanish" }] },
  { id: "ai-markdown", name: "Markdown with AI", description: "Cleaner Markdown than the standard converter.", how: "Agree to send the text to Anthropic.", category: "Intelligence", icon: Hash, accept: PDF, ai: true },
];

export const FORMAT_NAMES: Record<string, string> = {
  pdf: "PDF", pdfa: "PDF/A", docx: "Word (DOCX)", odt: "OpenDocument (ODT)", rtf: "Rich Text (RTF)",
  txt: "Plain text", md: "Markdown", html: "HTML", epub: "EPUB", jpg: "JPG", png: "PNG",
  pptx: "PowerPoint (PPTX)", xlsx: "Excel (XLSX)",
};

const KIND_BY_EXT: Record<string, string> = {
  docx: "docx", odt: "odt", rtf: "rtf", txt: "txt", md: "md", markdown: "md", html: "html", htm: "html",
  zip: "htmlzip", epub: "epub", pdf: "pdf", jpg: "jpg", jpeg: "jpg", png: "png", pptx: "pptx", xlsx: "xlsx",
};

/** Best guess from the name, for the UI only. The server decides from the file's contents. */
export const kindOf = (name: string) => KIND_BY_EXT[name.split(".").pop()?.toLowerCase() ?? ""];

// Menu label and icon color per category. Tiles tint the hue, so one value works in both themes.
export const CATEGORY_INFO: Record<Category, { label: string; hue: string; note?: string }> = {
  Organize: { label: "Organize PDF", hue: "#e5484d" },
  Optimize: { label: "Optimize PDF", hue: "#12a594" },
  "Convert to PDF": { label: "Convert to PDF", hue: "#f76b15" },
  "Convert from PDF": { label: "Convert from PDF", hue: "#3e63dd" },
  Edit: { label: "Edit PDF", hue: "#d6409f" },
  "Page layout": { label: "Page layout", hue: "#ad7f00" },
  "View and inspect": { label: "View and inspect", hue: "#0588a8" },
  Security: { label: "PDF Security", hue: "#5b5bd6" },
  Intelligence: { label: "AI Assistant", hue: "#8e4ec6", note: "Optional, sends text to Anthropic" },
};
