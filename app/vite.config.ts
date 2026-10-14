import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri serves the front end from this dev server while developing, and from `dist`
// in a release build. The port is fixed because tauri.conf.json points at it.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "safari16", outDir: "dist", emptyOutDir: true },
});
