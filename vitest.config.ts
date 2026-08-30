import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    /*
     * Resolve as a React Server Component build.
     *
     * `server-only` is a guard, not a library: its default export throws on
     * import so that a server module pulled into a client bundle fails loudly
     * at build time. Under Vitest that guard fires on modules the tests are
     * meant to exercise — the rewrite pipeline is server-side by design and
     * marked as such.
     *
     * This condition selects the package's `react-server` entry, which is
     * empty, so the guard keeps protecting the real bundle while the tests can
     * import the module. It is the same condition every `qa:*` script in
     * package.json already runs under, so it is not a new environment.
     */
    conditions: ["react-server"],
  },
});
