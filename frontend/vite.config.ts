/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // In dev, /api calls go to the local API so no CORS setup is needed.
  server: { proxy: { "/api": "http://localhost:4000" } },
  test: {
    environment: "jsdom",          // the components under test are about focus and the DOM
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    globals: true,
  },
});
