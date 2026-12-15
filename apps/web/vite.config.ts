import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  envDir: "../../",
  resolve: {
    alias: {
      // packages/shared est compilé en CommonJS pour l'API (NestJS). Servi tel quel au navigateur,
      // ce format casse les imports nommés (page blanche) : le portail utilise donc les sources
      // TypeScript du paquet, compilées par Vite en modules ES.
      "@camera-ftp/shared": fileURLToPath(
        new URL("../../packages/shared/src/index.ts", import.meta.url),
      ),
    },
  },
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["e2e/**"],
    css: false,
    testTimeout: 15_000,
    hookTimeout: 15_000,
    env: {
      VITE_USE_MOCKS: "true",
    },
  },
});
