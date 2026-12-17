import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: r("./src/") },
      // `server-only` throws outside a React Server environment; tests run server code directly.
      { find: /^next\/headers$/, replacement: r("./tests/support/next-headers.ts") },
      { find: /^server-only$/, replacement: r("./tests/support/empty.ts") },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/api/**/*.test.ts"],
    setupFiles: ["tests/support/setup.ts"],
    restoreMocks: true,
    coverage: { provider: "v8", include: ["src/server/**", "src/lib/**"] },
  },
});
