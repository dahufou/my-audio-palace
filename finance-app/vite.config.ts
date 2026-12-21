import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Config PostCSS vide : sans elle, Vite remonterait jusqu'au postcss.config.js
  // (Tailwind 3) du projet parent.
  css: { postcss: {} },
});
