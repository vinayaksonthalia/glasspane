import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    // disables the script-tag auto-init side effect during unit tests
    __GLASSPANE_TEST__: "true",
  },
  test: {
    environment: "happy-dom",
    setupFiles: ["test/setup.ts"],
    include: ["test/**/*.test.ts"],
  },
});
