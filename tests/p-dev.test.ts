/** `npm run dev`: as demos usam o pacote já construído e os `.sts`, que o Vite deve entregar como estão no disco. */
// @ts-ignore -- node só nos testes
import { readFileSync } from "node:fs";
// @ts-ignore
import { createServer as createHttp } from "node:http";
// @ts-ignore
import { join } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root: string = join(import.meta.dirname, "..");
let vite: ViteDevServer;
let http: any;

beforeAll(async () => {
  vite = await createServer({ root, configFile: join(root, "vite.config.ts"), logLevel: "silent", server: { middlewareMode: true, ws: false } });
  http = createHttp(vite.middlewares);
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
});

afterAll(async () => {
  http?.close();
  await vite?.close();
});

describe("vite em desenvolvimento", () => {
  it.each([
    ["dist/stagescript.browser.js", "text/javascript"],
    ["dist/stagescript.compiler.js", "text/javascript"],
    ["demo/hello/Main.sts", "text/plain"],
  ])("entrega %s sem transformar, como %s", async (file, type) => {
    const response = await fetch(`http://127.0.0.1:${http.address().port}/${file}`);
    expect(response.headers.get("content-type")).toBe(`${type}; charset=utf-8`);
    expect((await response.text()) === readFileSync(join(root, file), "utf8")).toBe(true);
  });
});
