import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    // The stylesheets are read as text by tests/textSize.test.ts; vitest leaves CSS empty otherwise.
    css: { include: [/src\/styles\/.+\.css/] },
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: [["text", { skipFull: false }]],
      include: ["src/**/*.ts", "src/**/*.tsx"],
      exclude: ["src/main.tsx"],
      thresholds: { lines: 90 },
    },
  },
});
