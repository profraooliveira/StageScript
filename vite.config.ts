/// <reference types="vitest/config" />
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

/**
 * No `npm run dev`, o pacote já construído (`dist/`, carregado por `<script>`) e os `.sts` (buscados pelo
 * loader) são dados da página, não módulos do projeto: saem como estão no disco, sem a transformação do Vite.
 */
const asIs = (): Plugin => ({
  name: "stagescript-as-is",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const path = (request.url ?? "").split("?")[0]!;
      const script = /^\/dist\/stagescript\.(browser|compiler)\.js$/.test(path);
      // `?import` e afins são o Vite pedindo um módulo: seguem o caminho normal
      if (request.url !== path || (!script && !path.endsWith(".sts"))) return next();
      const file = new URL(`.${path}`, import.meta.url);
      // `..` codificado não sai da pasta do projeto
      if (!file.href.startsWith(new URL(".", import.meta.url).href)) return next();
      readFile(fileURLToPath(file)).then(
        (body) => {
          response.setHeader("Content-Type", `${script ? "text/javascript" : "text/plain"}; charset=utf-8`);
          response.end(body);
        },
        () => next(),
      );
    });
  },
});

export default defineConfig({
  plugins: [asIs()],
  build: {
    lib: {
      entry: "src/index.ts",
      name: "StageScript",
      formats: ["es", "iife"],
      fileName: (format) => (format === "es" ? "stagescript.js" : "stagescript.iife.js"),
    },
    rolldownOptions: {
      // peer opcional (MovieClip com Lottie): nunca vai embutido
      external: ["lottie-web"].concat("react", "react-dom", "react-dom/client", "react/jsx-runtime", "@microsoft/signalr", "ws"),
      // getQualifiedClassName usa o nome da classe: a minificação não pode trocá-lo
      output: { keepNames: true },
    },
  },
  test: {
    environment: "node",
    // src/react importa o runtime pelo nome do pacote (fica externo no build)
    alias: [{ find: /^stagescript$/, replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)) }],
    // um só build antes de tudo (testes do stsc/CLI usam dist/)
    globalSetup: "tests/global-setup.ts",
    // testes que compilam com o TypeScript passam de 5 s em máquina ocupada, ainda mais com cobertura
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "bin/**/*.mjs"],
      exclude: ["**/*.d.ts"],
      reporter: ["text", "json", "json-summary", "html"],
      reportsDirectory: "coverage",
      // um pouco abaixo do medido: `npm run coverage` falha se a cobertura cair.
      // Nenhum arquivo de código é excluído; o que o Node não alcança continua contando.
      thresholds: { lines: 93, statements: 90, functions: 90, branches: 82 },
    },
  },
});
