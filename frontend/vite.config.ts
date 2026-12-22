import { copyFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// VITE_STATIC=1 builds the browser-only site for GitHub Pages into dist-pages. BASE_PATH is the folder it is served from.
const isStatic = process.env.VITE_STATIC === "1";
const outDir = isStatic ? "dist-pages" : "dist";

// Same rules the server sends as headers. connect-src 'self' means the page can't send files anywhere else.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; " +
  "worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";
const pages: Plugin = {
  name: "github-pages",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
  // GitHub Pages serves 404.html for unknown paths, so links such as /split open the app.
  closeBundle: () => copyFileSync(`${outDir}/index.html`, `${outDir}/404.html`),
};

export default defineConfig({
  base: isStatic ? process.env.BASE_PATH || "/" : "/",
  build: { outDir, target: "es2022" },
  plugins: [react(), tailwindcss(), ...(isStatic ? [pages] : [])],
  worker: { format: "es" },
  optimizeDeps: { exclude: ["mupdf"], include: ["fflate", "marked"] }, // pre-bundling loses track of mupdf's .wasm file in dev
  server: { proxy: { "/api": "http://localhost:8000" } },
});
