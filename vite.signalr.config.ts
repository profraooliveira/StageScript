/**
 * `stagescript/signalr` → `dist/stagescript.signalr.js` e, para `<script src>`, o IIFE que usa os
 * globais `StageScript` e `signalR` (uma só instância do runtime). Nada é embutido.
 */
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: "src/signalr/index.ts",
      name: "StageScriptSignalR",
      formats: ["es", "iife"],
      fileName: (format) => (format === "es" ? "stagescript.signalr.js" : "stagescript.signalr.iife.js"),
    },
    rolldownOptions: {
      external: ["stagescript", "@microsoft/signalr", "ws"],
      output: { keepNames: true, globals: { stagescript: "StageScript", "@microsoft/signalr": "signalR" } },
    },
  },
});
