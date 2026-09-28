/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The shared .env lives at the monorepo root (backend reads it too). Point Vite there so
  // VITE_* vars (e.g. VITE_AGGREGATOR_ROUTER_ADDRESS) load; only VITE_-prefixed vars are ever
  // exposed to the client bundle, so backend secrets in the root .env stay server-side.
  envDir: fileURLToPath(new URL("../../", import.meta.url)),
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: { port: 5173 },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
