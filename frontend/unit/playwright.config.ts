import { defineConfig } from "@playwright/test";

// Engine tests: plain Node, no browser or server.
export default defineConfig({ testDir: ".", fullyParallel: true });
