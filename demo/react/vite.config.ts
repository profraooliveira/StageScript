/** Demo de `stagescript/react`. Antes: `npm run build` na raiz. Depois: `npx vite demo/react`. */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
// o plugin vem do `dist/`, como num projeto com o pacote instalado
// @ts-ignore -- gerado por `npm run build`, sem declarações ao lado
import stagescript from "../../dist/node/vite-plugin.js";

const dist = (file: string): string => fileURLToPath(new URL(`../../dist/${file}`, import.meta.url));

export default defineConfig({
  plugins: [stagescript()],
  resolve: {
    // num projeto seu o pacote instalado resolve sozinho; aqui usamos o `dist/` do repositório
    alias: [
      { find: /^stagescript\/react$/, replacement: dist("stagescript.react.js") },
      { find: /^stagescript$/, replacement: dist("stagescript.js") },
    ],
    dedupe: ["react", "react-dom"],
  },
});
