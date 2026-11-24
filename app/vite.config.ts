import { playwright } from "@vitest/browser-playwright";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "web",
  plugins: [react()],
  // MapLibre alone is ~1 MB; only the Mapa page loads that chunk, on demand.
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1100 },
  server: { proxy: { "/api": "http://localhost:3000" } },
  // The web tests run in real Chromium. The API suite stays on bun test
  // (app/test), because bun:sqlite only exists under the Bun runtime.
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
