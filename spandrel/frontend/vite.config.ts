import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The production bundle is written next to the Python package so the SILAS gateway serves it at "/" together with /api/v1.
export default defineConfig({
  plugins: [react()],
  build: { outDir: "../silas/web/dist", emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 900 },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: process.env.SILAS_API || "http://127.0.0.1:8800", changeOrigin: false },
      "/health": { target: process.env.SILAS_API || "http://127.0.0.1:8800", changeOrigin: false },
    },
  },
});
