/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The single source-of-truth .env lives at the monorepo root (shared with the backend). Vite only
  // exposes VITE_-prefixed vars to the client bundle, so backend secrets in that file stay server-side.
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
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      include: ["src/**"],
      exclude: [
        // Non-logic / glue excluded from the coverage denominator (see plan).
        "src/components/ui/**",
        "src/abi/**",
        "src/assets/**",
        "src/test/**",
        "src/main.tsx",
        "src/App.tsx",
        "src/wagmi.ts",
        "src/vite-env.d.ts",
        "src/types/**",
        // Wallet/wagmi-heavy components: covered by e2e/manual, not unit tests.
        "src/components/WalletConnect.tsx",
        "src/components/SwapButton.tsx",
        "src/components/BridgeButton.tsx",
        "src/components/TokenSelect.tsx",
        "**/*.test.{ts,tsx}",
      ],
    },
  },
});
