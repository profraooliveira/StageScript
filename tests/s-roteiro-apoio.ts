/** Apoio aos testes s-roteiro*: compila com os tipos reais e executa com o runtime de verdade. */
import { expect } from "vitest";
import { compileProject, type CompileOptions } from "../src/compiler";
import * as runtime from "../src/index";
import { typeFiles } from "./tipos";

export { typeFiles };
export { runtime };

export function compile(sources: Record<string, string>, entry = "Main.sts", extra: Partial<CompileOptions> = {}) {
  return compileProject({ entry, readFile: (path) => sources[path], typeFiles, format: "iife", ...extra });
}

/** Compila e devolve a classe do arquivo de entrada; `log` recebe o que o `trace` escrever. */
export function load(sources: Record<string, string>, entry = "Main.sts") {
  const result = compile(sources, entry);
  expect(result.diagnostics).toEqual([]);
  const log: string[] = [];
  const scope = { ...runtime, trace: (...args: unknown[]) => log.push(args.map(String).join(" ")) };
  const Main = new Function("StageScript", `return ${result.code}`)(scope) as any;
  return { Main, log, code: result.code };
}

/** Executa o roteiro como classe de documento, num palco sem canvas. */
export function start(sources: Record<string, string>, entry = "Main.sts") {
  const loaded = load(sources, entry);
  const handle = runtime.run(loaded.Main, null);
  return { ...loaded, main: handle.root as any, stage: handle.stage, stop: handle.stop };
}

/** Os erros de compilação como `arquivo:linha:coluna mensagem`. */
export function errors(sources: Record<string, string>, entry = "Main.sts"): string[] {
  return compile(sources, entry).diagnostics.map((d) => `${d.file}:${d.line}:${d.column} ${d.message}`);
}
