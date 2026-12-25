/** Ferramentas que rodam em Node (compilador, `stsc`, plugin Vite) → `dist/node/`. */
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: true,
    target: "node22",
    outDir: "dist/node",
    emptyOutDir: true,
    rolldownOptions: {
      // peer opcional: nunca vai embutido
      external: ["lottie-web"].concat("react", "react-dom", "react-dom/client", "react/jsx-runtime", "@microsoft/signalr", "ws"),
      input: {
        compiler: "src/compiler/index.ts",
        compileFromFs: "src/tooling/compileFromFs.ts",
        "vite-plugin": "src/vite-plugin.ts",
      },
      output: { format: "es", entryFileNames: "[name].js", chunkFileNames: "[name]-[hash].js" },
    },
  },
});
