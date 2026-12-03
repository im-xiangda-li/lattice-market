import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@pq-crypto": path.resolve(__dirname, "../packages/pq-crypto/src/index.mjs"),
      "@uniswap-telemetry": path.resolve(__dirname, "../packages/agents/src/uniswap-telemetry.mjs"),
      "@deployments": path.resolve(__dirname, "../deployments"),
    },
  },
  server: {
    fs: {
      allow: [".."],
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    target: "es2022",
  },
});
