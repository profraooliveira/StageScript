/** `npm run pages`: a pasta publicada precisa funcionar numa subpasta, como no GitHub Pages. */
// @ts-ignore -- node só nos testes
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
// @ts-ignore
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-ignore -- script em JavaScript
import { buildPages } from "../scripts/build-pages.mjs";

const out: string = join(import.meta.dirname, ".tmp-pages");
const read = (path: string): string => readFileSync(join(out, path), "utf8");
let demos: string[] = [];

beforeAll(async () => {
  rmSync(out, { recursive: true, force: true });
  ({ demos } = await buildPages(out));
}, 60000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("pages", () => {
  const html = (): string[] => (readdirSync(out, { recursive: true }) as string[]).filter((f) => f.endsWith(".html"));

  it("traz a página inicial, as demos e os arquivos do navegador", () => {
    expect(demos.length).toBeGreaterThan(0);
    for (const demo of demos) expect(existsSync(join(out, demo, demo.endsWith("/") ? "index.html" : "")), demo).toBe(true);
    for (const file of ["index.html", ".nojekyll", "LICENSE.txt", "dist/stagescript.browser.js", "dist/stagescript.compiler.js",
      "dist/stagescript-types.json", "dist/THIRD-PARTY-NOTICES.txt", "demo/react/THIRD-PARTY-NOTICES.md"]) {
      expect(existsSync(join(out, file)), file).toBe(true);
    }
  });

  it("não usa caminho a partir da raiz do servidor, e os arquivos locais citados existem", () => {
    for (const file of html()) {
      const text = read(file);
      expect(text, file).not.toMatch(/["'(]\/(dist|demo|assets|img)\//);
      for (const [, target] of text.matchAll(/(?:src|href)="(?!https?:|data:|#)([^"]+)"/g)) {
        expect(existsSync(join(out, dirname(file), target!)), `${file} → ${target}`).toBe(true);
      }
    }
  });

  it("cada demo se ajusta à tela do celular e tem o caminho de volta", () => {
    for (const demo of demos) {
      const text = read(demo.endsWith("/") ? `${demo}index.html` : demo);
      expect(text, demo).toContain('content="width=device-width, initial-scale=1"');
      expect(text, demo).toContain('<a class="voltar" href="../../">');
      for (const [tag] of text.matchAll(/<html-stage [^>]*>/g)) {
        const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(tag)!;
        expect(tag, demo).toContain(`style="--w: ${width}; --h: ${height}"`);
      }
    }
  });

  it("não apaga uma pasta que não foi gerada por ele", async () => {
    await expect(buildPages(join(import.meta.dirname, "fixtures"))).rejects.toThrow(/não foi gerada/);
  });
});
