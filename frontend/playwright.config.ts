import { defineConfig } from "@playwright/test";

// Two sites: "server" is the self-hosted app (built frontend served by FastAPI), "pages" is the browser-only
// GitHub Pages build, served from a subfolder as GitHub does. Run one with --project=server or --project=pages.
const only = process.argv.join(" ").match(/--project[= ](\w+)/)?.[1];
const sites = [
  {
    name: "server", testMatch: "app.spec.ts", baseURL: "http://localhost:8000",
    command: "npm run build && cd ../backend && .venv/bin/uvicorn app.main:app --port 8000 --no-access-log", url: "http://localhost:8000/api/tools",
  },
  {
    name: "pages", testMatch: "pages.spec.ts", baseURL: "http://localhost:4173/PDFolio/",
    command: "npm run build:pages && npx vite preview --outDir dist-pages --port 4173 --strictPort", url: "http://localhost:4173/PDFolio/",
  },
].filter((s) => !only || s.name === only);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  projects: sites.map(({ name, testMatch, baseURL }) => ({ name, testMatch, use: { baseURL } })),
  webServer: sites.map(({ command, url, name }) => ({
    command, url, reuseExistingServer: true, timeout: 120_000, env: name === "pages" ? { VITE_STATIC: "1", BASE_PATH: "/PDFolio/" } : {},
  })),
});
