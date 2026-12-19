/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Link previews need absolute URLs, which a static build doesn't otherwise know.
 * Set VITE_PUBLIC_URL when deploying somewhere else; the default keeps a plain
 * `npm run build` producing a working card rather than a broken placeholder.
 */
const publicUrl = (process.env.VITE_PUBLIC_URL ?? "https://jobtrackr-web.onrender.com").replace(/\/+$/, "");

const shareCardUrls = {
  name: "share-card-urls",
  transformIndexHtml: (html: string) => html.replaceAll("%PUBLIC_URL%", publicUrl),
};

export default defineConfig({
  plugins: [react(), shareCardUrls],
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
