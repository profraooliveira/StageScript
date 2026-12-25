/** `npm run server`: nada fora da pasta servida e só pedidos feitos a esta máquina. */
// @ts-ignore -- node só nos testes
import { spawn } from "node:child_process";
// @ts-ignore
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
// @ts-ignore
import { get } from "node:http";
// @ts-ignore
import { tmpdir } from "node:os";
// @ts-ignore
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const script: string = join(import.meta.dirname, "../scripts/serve.mjs");
const base: string = mkdtempSync(join(tmpdir(), "sts-serve-"));
const root: string = join(base, "site");
let server: any;
let port = 0;

beforeAll(async () => {
  mkdirSync(join(root, "sub"), { recursive: true });
  mkdirSync(join(base, "fora"));
  writeFileSync(join(root, "sub/dentro.txt"), "dentro");
  writeFileSync(join(base, "fora/segredo.txt"), "segredo");
  writeFileSync(join(base, "fora/index.html"), "segredo");
  symlinkSync(join(base, "fora/segredo.txt"), join(root, "arquivo.txt"));
  symlinkSync(join(base, "fora"), join(root, "pasta"), "junction");
  symlinkSync(join(root, "sub/dentro.txt"), join(root, "atalho.txt"));
  server = spawn("node", [script, "--port", "0", "--root", root]);
  port = await new Promise<number>((done, fail) => {
    server.on("exit", fail);
    server.stdout.on("data", (data: unknown) => {
      const found = /localhost:(\d+)/.exec(String(data));
      if (found) done(Number(found[1]));
    });
  });
});

afterAll(() => {
  server?.kill();
  rmSync(base, { recursive: true, force: true });
});

const request = (path: string, host = `localhost:${port}`): Promise<{ status: number; body: string }> =>
  new Promise((done, fail) => {
    get({ host: "127.0.0.1", port, path, headers: { host } }, (response: any) => {
      let body = "";
      response.on("data", (chunk: unknown) => (body += String(chunk)));
      response.on("end", () => done({ status: response.statusCode, body }));
    }).on("error", fail);
  });

describe("servidor de desenvolvimento", () => {
  it("serve os arquivos da pasta, inclusive por link que continua dentro dela", async () => {
    expect(await request("/sub/dentro.txt")).toEqual({ status: 200, body: "dentro" });
    expect(await request("/atalho.txt")).toEqual({ status: 200, body: "dentro" });
    expect((await request("/sub/dentro.txt", `127.0.0.1:${port}`)).status).toBe(200);
  });

  it("recusa link simbólico que aponta para fora", async () => {
    for (const path of ["/arquivo.txt", "/pasta/segredo.txt", "/pasta/"]) {
      const answer = await request(path);
      expect(answer.status, path).toBe(403);
      expect(answer.body, path).not.toContain("segredo");
    }
  });

  it("recusa pedido com outro nome no cabeçalho Host", async () => {
    for (const host of ["exemplo.test", `exemplo.test:${port}`, "localhost", `localhost:${port + 1}`]) {
      expect((await request("/sub/dentro.txt", host)).status, host).toBe(403);
    }
  });
});
