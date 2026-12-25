/** Apoio aos testes r-*: React com `act` e compilação de `.sts` para executar no teste. */
// @ts-ignore -- node só nos testes
import { readFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
import { expect } from "vitest";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import * as runtime from "stagescript";
import * as stsReact from "../src/react";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

export const { act, createElement: h } = React;

const roots: Root[] = [];

/** Monta um elemento React num `div` do `body`. */
export async function mount(element: React.ReactNode, strict = false) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const render = (next: React.ReactNode) =>
    act(async () => root.render(strict ? h(React.StrictMode, null, next) : next));
  await render(element);
  const unmount = () => act(async () => root.unmount());
  return { container, root, render, unmount };
}

export async function cleanup(): Promise<void> {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.innerHTML = "";
  await new Promise((resolve) => setTimeout(resolve, 5));
}

export { React, runtime, stsReact };

// ---- compilar e executar `.sts`

import { typeFiles } from "./tipos";
import { compileProject, type CompileOptions } from "../src/compiler";

export { typeFiles };

const repo: string = join(import.meta.dirname, "..");

/** Os `.d.ts` de `node_modules` do repositório (tipos do React). */
export const resolveTypeFile = (path: string): string | undefined => {
  try {
    return readFileSync(join(repo, path), "utf8");
  } catch {
    return undefined;
  }
};

export function compile(sources: Record<string, string>, entry = "Main.sts", extra: Partial<CompileOptions> = {}) {
  return compileProject({
    entry,
    readFile: (path) => sources[path],
    typeFiles,
    resolveTypeFile,
    format: "iife",
    globals: { "stagescript/react": "StsReact", react: "React" },
    ...extra,
  });
}

/** Compila e executa: devolve a classe exportada pelo arquivo de entrada. `scope` = globais extras. */
export function load(
  sources: Record<string, string>,
  entry = "Main.sts",
  extra: Partial<CompileOptions> = {},
  scope: Record<string, unknown> = {},
): any {
  const result = compile(sources, entry, extra);
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const all = { StageScript: runtime, StsReact: stsReact, React, ...scope };
  return new Function(...Object.keys(all), `return ${result.code}`)(...Object.values(all));
}
