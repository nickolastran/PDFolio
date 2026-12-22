import vietnamese from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-vietnamese-400-normal.woff?url&no-inline";
import latin from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url&no-inline";
import { UserError, type In } from "./core";
import { setSiteFonts } from "./fonts";
import { inspect } from "./inspect";
import { OPS } from "./ops";
import { find } from "./redact";

export type Ask = { id: number; job: string; files: File[]; options: Record<string, unknown> };

const load = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());
const fonts = Promise.all([load(vietnamese), load(latin)]).then(([v, l]) => setSiteFonts(v, l)).catch((e) => console.warn("Font not loaded", e));

self.onmessage = async ({ data: { id, job, files, options } }: MessageEvent<Ask>) => {
  try {
    await fonts;
    const input: In[] = await Promise.all(files.map(async (f) => ({ name: f.name ?? "document.pdf", data: new Uint8Array(await f.arrayBuffer()) })));
    const result = job === "inspect" ? inspect(input[0]) : job === "find" ? find(input[0], options.terms as string[]) : await OPS[job](input, options);
    postMessage({ id, result });
  } catch (e) {
    if (!(e instanceof UserError)) console.warn(e);
    // Engine errors are technical, so only show the ones written for people.
    postMessage({ id, error: e instanceof UserError ? e.message : "This file couldn't be processed. It may be damaged or too large for this browser. For a PDF, try Repair PDF first." });
  }
};
postMessage("ready"); // the engine loads asynchronously, and messages sent before this line would be lost
