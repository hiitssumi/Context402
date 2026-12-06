import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

// The dashboard calls the Gateway's /v1 API on the same origin (ADR-0011); in dev Vite proxies it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    proxy: { "/v1": process.env.GATEWAY_URL || "http://localhost:8080" },
    fs: { allow: [".."] }, // web/src imports chain/src/records.ts
  },
});
