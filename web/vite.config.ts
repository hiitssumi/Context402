import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Web tests import the Gateway's own signing.ts to cross-check the canonical request;
  // resolve its `viem` import from this package (the Gateway's node_modules is not part of the web CI job).
  resolve: { dedupe: ["viem"] },
  test: { environment: "node" },
});
