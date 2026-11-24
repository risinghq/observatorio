import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react()],
  // MapLibre alone is ~1 MB; only the Mapa page loads that chunk, on demand.
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1100 },
  server: { proxy: { "/api": "http://localhost:3000" } },
});
