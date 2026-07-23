import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: { index: "src/index.ts" },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    clean: true,
    minify: false,
    target: "es2020",
  },
  {
    // Zero-build script-tag bundle (FR-1). This is what the size gate measures.
    entry: { "glasspane.iife": "src/index.ts" },
    format: ["iife"],
    outExtension: () => ({ js: ".js" }),
    globalName: "Glasspane",
    sourcemap: true,
    minify: true,
    target: "es2020",
    // web-vitals is bundled in — the script tag path must be dependency-free.
    noExternal: ["web-vitals"],
    footer: {
      // expose the API object itself rather than the module namespace default
      js: "Glasspane=Glasspane.Glasspane||Glasspane;",
    },
  },
]);
