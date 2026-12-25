/**
 * Entrada do `<script src="dist/stagescript.browser.js">` (IIFE, global `StageScript`):
 * o runtime inteiro mais o loader, numa única instância. O compilador vem à parte, sob demanda.
 */
import { createLoader, rewriteSpecifiers, runtimeShim, type CompilerApi } from "./loader";

export * from "./index";
export { createLoader, formatDiagnostic } from "./loader";
export type { LoaderEnv, LoadResult, CompilerApi } from "./loader";

function browserLoader() {
  const script = document.currentScript as HTMLScriptElement | null;
  const baseUrl = new URL(".", script?.src || document.baseURI).href;
  const option = (name: string): string | undefined => {
    const value = script?.getAttribute(name);
    return value ? new URL(value, document.baseURI).href : undefined;
  };
  let shim: string | undefined;

  const loader = createLoader({
    document,
    baseUrl,
    compilerUrl: option("sts-compiler"),
    typesUrl: option("sts-types"),
    typeCheck: script?.getAttribute("sts-typecheck") !== "false",
    showErrors: script?.getAttribute("sts-errors") !== "false",

    async fetchText(url) {
      const response = await fetch(url, { cache: "no-cache" });
      // servidores com fallback de SPA respondem 200 com HTML para arquivo inexistente
      if (!response.ok || response.headers.get("content-type")?.includes("text/html")) return undefined;
      return response.text();
    },

    loadCompiler: (url) =>
      new Promise<CompilerApi>((resolve, reject) => {
        const tag = document.createElement("script");
        tag.src = url;
        tag.onload = () => resolve((globalThis as any).StageScriptCompiler);
        tag.onerror = () => reject(new Error(`Não foi possível carregar o compilador: ${url}`));
        document.head.appendChild(tag);
      }),

    async evaluate(code) {
      const moduleUrl = (text: string) => URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
      shim ??= moduleUrl(runtimeShim());
      const url = moduleUrl(rewriteSpecifiers(code, shim, document.baseURI));
      try {
        return (await import(/* @vite-ignore */ url)).default;
      } finally {
        URL.revokeObjectURL(url);
      }
    },
  });

  if (script && !script.hasAttribute("sts-manual")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void loader.start());
    else queueMicrotask(() => void loader.start());
  }
  return loader;
}

/** O loader desta página (`undefined` fora do navegador). */
export const loader = typeof document !== "undefined" ? browserLoader() : undefined;
