// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sprite } from "../src/display/Sprite";
import { StageScaleMode } from "../src/display/StageScaleMode";
import { run } from "../src/run";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("run: alvo e falhas", () => {
  class Main extends Sprite {}

  it("seletor sem elemento ou que não é canvas é erro com o seletor na mensagem", () => {
    document.body.innerHTML = `<div id="d"></div>`;
    expect(() => run(Main, "#nada")).toThrow('nenhum elemento corresponde a "#nada"');
    expect(() => run(Main, "#d")).toThrow(TypeError);
  });

  it("aceita o canvas pelo seletor", () => {
    document.body.innerHTML = `<canvas id="c"></canvas>`;
    document.querySelector("canvas")!.getContext = () => null;
    const app = run(Main, "#c");
    expect(app.root.stage).toBe(app.stage);
    app.stop();
  });

  it("pageMode cria um canvas que ocupa a janela, sem escala", () => {
    const app = run(Main, null, { pageMode: true });
    const canvas = document.querySelector("canvas")!;
    expect([canvas.parentElement, canvas.style.position, canvas.style.width]).toEqual([document.body, "fixed", "100%"]);
    expect(app.stage.scaleMode).toBe(StageScaleMode.NO_SCALE);
    app.stop();
  });

  it("se o construtor falha, o canvas criado é removido e o erro sobe", () => {
    class Quebrada extends Sprite {
      constructor() {
        super();
        throw new Error("no construtor");
      }
    }
    expect(() => run(Quebrada, null, { pageMode: true })).toThrow("no construtor");
    expect(document.querySelector("canvas")).toBeNull();
    // a falha não deixa o palco "pendurado" para o próximo objeto criado
    expect(new Sprite().stage).toBeNull();
  });

  it("usa stsFrameRate da classe, e a opção tem precedência", () => {
    class Rapida extends Sprite {
      static stsFrameRate = 48;
    }
    const a = run(Rapida);
    const b = run(Rapida, null, { frameRate: 12 });
    expect([a.stage.frameRate, b.stage.frameRate]).toEqual([48, 12]);
    a.stop();
    b.stop();
  });
});

describe("entrada do navegador (stagescript.browser.js)", () => {
  it("cria o loader da página, que não inicia sozinho com sts-manual", async () => {
    const script = document.createElement("script");
    script.setAttribute("sts-manual", "");
    Object.defineProperty(document, "currentScript", { configurable: true, get: () => script });
    const buscas = vi.spyOn(globalThis, "fetch");
    const entrada = await import("../src/browser");
    await new Promise((r) => setTimeout(r, 0));
    expect(typeof entrada.loader!.start).toBe("function");
    expect(typeof entrada.run).toBe("function");
    expect(buscas).not.toHaveBeenCalled();
    delete (document as any).currentScript;
    buscas.mockRestore();
  });

  it("HTML devolvido no lugar de um arquivo (fallback de SPA) conta como arquivo inexistente", async () => {
    vi.resetModules();
    document.body.innerHTML = `<script type="text/stagescript" src="Falta.sts"></script>`;
    const pedidos: string[] = [];
    const buscas = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      pedidos.push(String(url));
      return new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
    });
    const erros = vi.spyOn(console, "error").mockImplementation(() => {});
    const { loader } = await import("../src/browser");
    void loader!.start();
    await vi.waitFor(() => expect(erros).toHaveBeenCalled());
    expect(String(erros.mock.calls[0])).toMatch(/não encontrado.*Falta\.sts/i);
    expect(pedidos.join()).toContain("Falta.sts");
    buscas.mockRestore();
    erros.mockRestore();
  });
});
