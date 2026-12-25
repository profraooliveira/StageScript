/**
 * Artefatos de `<script src>`: `stagescript.browser.js` (runtime + loader) e, com `--mode compiler`,
 * `stagescript.compiler.js` (compilador + TypeScript). Rodam depois do build principal, no mesmo `dist/`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/**
 * `stagescript.compiler.js` redistribui o compilador do TypeScript (Apache-2.0): a licença e os avisos
 * dele vão no topo do bundle, que costuma ser copiado sozinho, e em `dist/THIRD-PARTY-NOTICES.txt`
 * (que cobre também as `lib.*.d.ts` de `stagescript-types.json`).
 */
function typescriptNotices() {
  const read = (name: string) =>
    readFileSync(fileURLToPath(new URL(`./node_modules/typescript/${name}`, import.meta.url)), "utf8").replaceAll("\r\n", "\n");
  const text = [
    "stagescript.compiler.js e stagescript-types.json incluem material do TypeScript,",
    "Copyright (c) Microsoft Corporation, sob a Apache License 2.0.",
    "O build do StageScript empacota e minifica o compilador, e reúne as lib.*.d.ts num só JSON.",
    "",
    read("LICENSE.txt"),
    read("ThirdPartyNoticeText.txt"),
  ].join("\n");
  // o texto vai dentro de um comentário: não pode fechá-lo antes da hora
  return { text, banner: `/*!\n${text.replaceAll("*/", "* /")}\n*/` };
}

export default defineConfig(({ mode }) => {
  const compiler = mode === "compiler";
  const notices = compiler ? typescriptNotices() : undefined;
  return {
    plugins: notices && [
      {
        name: "third-party-notices",
        generateBundle() {
          this.emitFile({ type: "asset" as const, fileName: "THIRD-PARTY-NOTICES.txt", source: notices.text });
        },
      },
    ],
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      emptyOutDir: false,
      lib: {
        entry: compiler ? "src/browser-compiler.ts" : "src/browser.ts",
        name: compiler ? "StageScriptCompiler" : "StageScript",
        formats: ["iife"],
        fileName: () => (compiler ? "stagescript.compiler.js" : "stagescript.browser.js"),
      },
      chunkSizeWarningLimit: 10000,
      rolldownOptions: {
        // peer opcional: o `import()` fica no código e o importmap da página o resolve
        external: ["lottie-web"].concat("react", "react-dom", "react-dom/client", "react/jsx-runtime", "@microsoft/signalr", "ws"),
        // o runtime usa o nome das classes (getQualifiedClassName)
        output: { keepNames: !compiler, postBanner: notices?.banner },
      },
    },
  };
});
