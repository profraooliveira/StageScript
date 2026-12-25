/** Todo bloco ```actionscript do README e de docs/guide compila com o compilador e os tipos reais. */
// @ts-ignore -- node só nos testes
import { readdirSync, readFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileProject } from "../src/compiler";
import { describeSource } from "../src/loader";
import { typeFiles } from "./tipos";

const root: string = join(import.meta.dirname, "..");
const documents: string[] = [
  "README.md",
  ...(readdirSync(join(root, "docs/guide")) as string[]).filter((f) => f.endsWith(".md")).sort().map((f) => `docs/guide/${f}`),
];

/**
 * `fragment` no info string marca um trecho ilustrativo, que não é compilado; outra palavra é o
 * nome do arquivo de um roteiro (bloco sem classe): ```actionscript Main
 */
function blocks(markdown: string) {
  return [...markdown.matchAll(/^```actionscript([^\n]*)\n([\s\S]*?)^```$/gm)].map((m) => ({
    fragment: m[1]!.trim() === "fragment",
    script: m[1]!.trim() === "fragment" ? "" : m[1]!.trim(),
    source: m[2]!,
    line: markdown.slice(0, m.index).split("\n").length,
  }));
}

function pathOf({ source, script }: { source: string; script: string }): string {
  if (script) return `${script}.sts`;
  const { packageName, className } = describeSource(source);
  const name = className ?? /\bpublic\s+interface\s+(\w+)/.exec(source)?.[1];
  if (!name) throw new Error(`bloco sem classe ou interface pública:\n${source}`);
  return [...(packageName ? packageName.split(".") : []), name].join("/") + ".sts";
}

const all = documents.map((file) => ({ file, blocks: blocks(readFileSync(join(root, file), "utf8")) }));

describe("exemplos .sts da documentação", () => {
  it("os fragmentos são minoria", () => {
    const list = all.flatMap((d) => d.blocks);
    const fragments = list.filter((b) => b.fragment).length;
    expect(list.length).toBeGreaterThan(0);
    expect(fragments).toBeLessThan(list.length / 4);
  });

  for (const { file, blocks: list } of all) {
    const complete = list.filter((b) => !b.fragment);
    // as classes de um mesmo documento enxergam umas às outras
    const project = new Map<string, string>();
    for (const block of complete) {
      const path = pathOf(block);
      if (!project.has(path)) project.set(path, block.source);
    }
    for (const block of complete) {
      it(`${file}:${block.line} compila`, () => {
        const entry = pathOf(block);
        const result = compileProject({
          entry,
          readFile: (path) => (path === entry ? block.source : project.get(path)),
          typeFiles,
          format: "esm",
          packages: { three: "three" },
        });
        expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      });
    }
  }
});
