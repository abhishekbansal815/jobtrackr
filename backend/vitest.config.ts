import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The suite runs entirely on pg-mem and never opens a real connection, but
    // config.ts is evaluated on import and demands DATABASE_URL and JWT_SECRET
    // whenever NODE_ENV is "production". Pinning the environment here keeps the
    // tests hermetic: they pass the same way locally, in CI, and anywhere the
    // surrounding shell happens to have NODE_ENV=production set.
    env: { NODE_ENV: "test" },
  },
});
