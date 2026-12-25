/** Comportamento das demos, com o fonte de verdade e o runtime de verdade. */
// @ts-ignore -- node só nos testes
import { readFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileProject } from "../src/compiler";
import { runtime, start, typeFiles } from "./s-roteiro-apoio";

const hello: string = join(import.meta.dirname, "../demo/hello");
const read = (path: string): string => readFileSync(join(hello, path), "utf8");

describe("demo hello", () => {
  it.each(["Main.sts", "Roteiro.sts"])("%s: o toque conta mesmo que a bola saia de baixo do dedo", (entry) => {
    const { main, stage, stop } = start({ [entry]: read(entry), "shapes/Ball.sts": read("shapes/Ball.sts") }, entry);
    const ball = main.getChildAt(0);
    const x: number = ball.x;
    stage._injectMouse(runtime.MouseEvent.MOUSE_DOWN, x, ball.y);
    ball.x += 200;
    stage._injectMouse(runtime.MouseEvent.MOUSE_UP, x, ball.y);
    expect(main.getChildAt(1).text).toBe("Cliques: 1");
    stop();
  });
});

describe("demo net", () => {
  const net: string = join(import.meta.dirname, "../demo/net");
  const carregar = (entry: string): any => {
    const result = compileProject({
      entry,
      readFile: (path) => {
        try {
          return readFileSync(join(net, path), "utf8");
        } catch {
          return undefined;
        }
      },
      typeFiles,
      format: "iife",
    });
    expect(result.diagnostics).toEqual([]);
    return new Function("StageScript", `return ${result.code}`)(runtime);
  };
  // o formato de moeda usa espaço não separável depois do "R$"
  const espacos = (texto: string) => texto.replace(/\u00a0/g, " ");

  it("o total do pedido e o preço do produto aparecem como moeda brasileira", async () => {
    const tela = Object.assign(Object.create(carregar("Main.sts").prototype), {
      api: { post: async () => ({ id: 7, criadoEm: new Date(2026, 0, 1), total: () => 1234.5 }) },
      pedido: { text: "" },
    });
    await tela.aoComprar(null);
    expect(espacos(tela.pedido.text)).toBe("pedido 7 de 2026: R$ 1.234,50");
    const Produto = carregar("loja/Produto.sts");
    const produto = Object.assign(new Produto(), { nome: "Caneta", preco: 2.5 });
    expect(espacos(produto.rotulo())).toBe("Caneta - R$ 2,50");
  });
});
