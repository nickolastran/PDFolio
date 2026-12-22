import { TOOLS } from "./tools";

/** True for the GitHub Pages build: there is no server, so only the browser tools work. */
export const STATIC = import.meta.env.VITE_STATIC === "1";
export const SOURCE = "https://github.com/nickolastran/PDFolio";
const BROWSER_MB = 200; // the engine needs several times this much memory

export type ToolSpec = { min_files: number; max_files: number; browser: boolean; file_mb: number };
type Limits = { file_mb: number; total_mb: number; files: number };
export type ToolList = { tools: Record<string, ToolSpec>; limits: Limits };
export type JobStatus = { status: "queued" | "running" | "done" | "failed"; error: string | null; name?: string; ext?: string };

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.detail ?? "Something went wrong");
  return body as T;
}

/** What works here: the server's tools, plus every browser tool the server doesn't have. */
export async function getTools(): Promise<ToolList> {
  type Reply = { tools: Record<string, Omit<ToolSpec, "browser" | "file_mb">>; limits: Limits };
  const server = STATIC ? null : await fetch("/api/tools").then((r) => json<Reply>(r)).catch(() => null);
  const limits = server?.limits ?? { file_mb: STATIC ? BROWSER_MB : 0, total_mb: STATIC ? BROWSER_MB : 0, files: 20 };
  const tools: ToolList["tools"] = {};
  for (const t of TOOLS) {
    const own = server?.tools[t.id];
    const [min_files, max_files] = t.files ?? [1, 1];
    if (own) tools[t.id] = { ...own, browser: false, file_mb: limits.file_mb };
    else if (t.browser) tools[t.id] = { min_files, max_files, browser: true, file_mb: BROWSER_MB };
  }
  return { tools, limits };
}

export function createJob(tool: string, files: File[], options: object = {}) {
  const form = new FormData();
  form.append("tool", tool);
  form.append("options", JSON.stringify(options));
  files.forEach((f) => form.append("files", f));
  return fetch("/api/jobs", { method: "POST", body: form }).then((r) => json<{ id: string }>(r));
}

export const getFormats = () => fetch("/api/formats").then((r) => json<Record<string, string[]>>(r));

export const getJob = (id: string) => fetch(`/api/jobs/${id}`).then((r) => json<JobStatus>(r));
export const deleteJob = (id: string) => fetch(`/api/jobs/${id}`, { method: "DELETE" });
export function downloadUrl(id: string, deleteAfter: boolean, name?: string) {
  const q = new URLSearchParams();
  if (deleteAfter) q.set("delete", "true");
  if (name) q.set("name", name);
  return `/api/jobs/${id}/download${q.size ? `?${q}` : ""}`;
}

/** Fetch the result for an in-page preview; never deletes it. */
export const fetchResult = (id: string) => fetch(downloadUrl(id, false)).then((r) => {
  if (!r.ok) throw new Error("Could not load the preview");
  return r.blob();
});
