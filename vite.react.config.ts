/** `stagescript/react` → `dist/stagescript.react.js`. React e o runtime ficam de fora. */
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: { entry: "src/react/index.ts", formats: ["es"], fileName: () => "stagescript.react.js" },
    rolldownOptions: {
      // o runtime é importado como `stagescript`: uma só instância na aplicação
      external: [/^react($|\/)/, /^react-dom($|\/)/, "stagescript", "lottie-web", "@microsoft/signalr", "ws"],
      output: { keepNames: true },
    },
  },
});
