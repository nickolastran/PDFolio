// Runs PDF tools in the browser, off the main thread. The 10 MB engine loads only when first needed.
import type { Out } from "./core";
import type { Report } from "./inspect";
import type { Hit } from "./redact";

type Waiting = { resolve: (v: never) => void; reject: (e: Error) => void };
let worker: Worker | null = null;
let ready: Promise<void>;
let nextId = 0;
const waiting = new Map<number, Waiting>();

function stop(message: string) {
  worker?.terminate();
  worker = null;
  waiting.forEach((w) => w.reject(new Error(message)));
  waiting.clear();
}

function ask<T>(job: string, files: File[], options: object = {}): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    let start: () => void;
    ready = new Promise((r) => { start = r; });
    worker.onmessage = ({ data }) => {
      if (data === "ready") return start();
      const w = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) w?.reject(new Error(data.error));
      else w?.resolve(data.result as never);
    };
    worker.onerror = () => stop("The PDF engine couldn't run in this browser. Reload the page, or try a smaller file.");
  }
  return new Promise<T>((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject } as Waiting);
    const target = worker!;
    ready.then(() => target.postMessage({ id, job, files, options }));
  });
}

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf", ".zip": "application/zip", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".txt": "text/plain", ".md": "text/markdown", ".html": "text/html",
};
export type Result = { blob: Blob; ext: string; note?: string };

export async function run(tool: string, files: File[], options: object): Promise<Result> {
  const { data, ext, note } = await ask<Out>(tool, files, options);
  return { blob: new Blob([data as BlobPart], { type: TYPES[ext] }), ext, note };
}
export const inspect = (file: File) => ask<Report>("inspect", [file]);
export const find = (file: File, terms: string[]) => ask<Hit[]>("find", [file], { terms });
