// @vitest-environment happy-dom
/** Nível 1: StsStage, Sts, useStsObject, useStsEvent e a regra de posse. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Event, HtmlSprite, HtmlText, MouseEvent, Sprite, Stage } from "stagescript";
import { Sts, StsStage, ReactOwnershipError, useStsEvent, useStsObject } from "../src/react";
import { act, cleanup, h, mount, React } from "./r-support";

const log: string[] = [];

/** rAF controlado: `pending` são os quadros agendados e não cancelados. */
const pending = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let clock = 0;
let balance = 0;

function frames(count: number): void {
  for (let i = 0; i < count; i++) {
    clock += 100;
    const due = [...pending.values()];
    pending.clear();
    due.forEach((callback) => callback(performance.now() + clock));
  }
}

beforeEach(() => {
  log.length = 0;
  pending.clear();
  balance = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    pending.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void pending.delete(id));
  // contagem líquida de listeners em qualquer alvo (canvas, window, document)
  for (const target of [HTMLCanvasElement.prototype, window, document] as any[]) {
    const add = target.addEventListener;
    const remove = target.removeEventListener;
    vi.spyOn(target, "addEventListener").mockImplementation(function (this: any, ...args: any[]) {
      // o próprio react-dom ouve `selectionchange` no document, uma vez, e não solta
      if (args[0] !== "selectionchange") balance++;
      return add.apply(this, args);
    });
    vi.spyOn(target, "removeEventListener").mockImplementation(function (this: any, ...args: any[]) {
      balance--;
      return remove.apply(this, args);
    });
  }
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

let instances = 0;

class Bola extends Sprite {
  id = ++instances;
  quadros = 0;
  constructor() {
    super();
    this.addEventListener(Event.ENTER_FRAME, () => {
      this.quadros++;
      log.push(`quadro:${this.id}`);
    });
    this.addEventListener(Event.REMOVED_FROM_STAGE, () => log.push(`saiu:${this.id}`));
  }
}

describe("StsStage", () => {
  it("monta, chama onReady, roda quadros e desmonta sem deixar laço nem listener", async () => {
    instances = 0;
    const onReady = vi.fn();
    const view = await mount(h(StsStage<Bola>, { documentClass: Bola, width: 200, height: 100, frameRate: 30, backgroundColor: 0x112233, onReady }));
    const [stage, root] = onReady.mock.calls[0]! as [Stage, Bola];
    expect(root).toBeInstanceOf(Bola);
    expect([stage.stageWidth, stage.stageHeight, stage.frameRate, stage.color]).toEqual([200, 100, 30, 0x112233]);
    expect(view.container.querySelectorAll("canvas")).toHaveLength(1);
    expect(pending.size).toBe(1);
    expect(balance).toBeGreaterThan(0);
    frames(3);
    expect(root.quadros).toBe(3);

    await view.unmount();
    expect(pending.size).toBe(0);
    expect(balance).toBe(0);
    expect(log).toContain("saiu:1");
    log.length = 0;
    frames(3);
    expect(log).toEqual([]);
  });

  it("StrictMode: um só canvas e um só laço; a instância descartada não recebe mais quadros", async () => {
    instances = 0;
    const ready: Bola[] = [];
    const view = await mount(h(StsStage<Bola>, { documentClass: Bola, onReady: (_s, root) => ready.push(root) }), true);
    expect(ready).toHaveLength(2);
    expect(view.container.querySelectorAll("canvas")).toHaveLength(1);
    expect(pending.size).toBe(1);
    log.length = 0;
    frames(2);
    expect(log).toEqual([`quadro:${ready[1]!.id}`, `quadro:${ready[1]!.id}`]);
    await view.unmount();
    expect(pending.size).toBe(0);
    expect(balance).toBe(0);
  });

  it("muda frameRate e cor sem recriar; muda o tamanho recriando", async () => {
    const onReady = vi.fn();
    const view = await mount(h(StsStage<Bola>, { documentClass: Bola, frameRate: 24, onReady }));
    await view.render(h(StsStage<Bola>, { documentClass: Bola, frameRate: 60, backgroundColor: 0xff0000, onReady }));
    expect(onReady).toHaveBeenCalledTimes(1);
    expect([onReady.mock.calls[0]![0].frameRate, onReady.mock.calls[0]![0].color]).toEqual([60, 0xff0000]);
    await view.render(h(StsStage<Bola>, { documentClass: Bola, width: 300, onReady }));
    expect(onReady).toHaveBeenCalledTimes(2);
    expect(view.container.querySelectorAll("canvas")).toHaveLength(1);
  });
});

class Painel extends HtmlSprite {
  titulo: HtmlText | null = null;
  area: HtmlSprite | null = null;
  constructor() {
    super();
    log.push("criado");
    this.addEventListener(Event.ADDED_TO_STAGE, () => log.push(`entrou:${this.titulo?.text}`));
    this.addEventListener(Event.REMOVED_FROM_STAGE, () => log.push(`saiu:${this.element.isConnected}`));
  }
}

const conteudo = [h("h2", { id: "titulo", key: "t" }, "Placar"), h("div", { id: "area", key: "a" })];

describe("Sts e useStsObject", () => {
  it("liga a classe, preenche os nomes, dispara os eventos e devolve a instância por ref", async () => {
    const ref = React.createRef<Painel>();
    const view = await mount(h(Sts<Painel>, { as: "section", stsClass: Painel, ref, className: "p" }, ...conteudo));
    const painel = ref.current!;
    expect(painel).toBeInstanceOf(Painel);
    expect(painel.element.tagName).toBe("SECTION");
    expect(painel.element.className).toBe("p");
    expect(painel.titulo).toBeInstanceOf(HtmlText);
    expect(painel.area!.element.id).toBe("area");
    expect(log).toEqual(["criado", "entrou:Placar"]);
    log.length = 0;
    await view.unmount();
    expect(log).toEqual(["saiu:true"]);
    expect(ref.current).toBeNull();
  });

  it("StrictMode: entra, sai e entra; desmontar solta os listeners nativos", async () => {
    const cliques = vi.fn();
    class Clicavel extends HtmlSprite {
      constructor() {
        super();
        this.addEventListener(MouseEvent.CLICK, cliques);
      }
    }
    const ref = React.createRef<Clicavel>();
    const view = await mount(h(Sts<Clicavel>, { stsClass: Clicavel, ref }), true);
    const node = ref.current!.element;
    node.click();
    expect(cliques).toHaveBeenCalledTimes(1);
    await view.unmount();
    node.click();
    expect(cliques).toHaveBeenCalledTimes(1);
  });

  it("useStsObject devolve a instância depois de montar e a solta ao desmontar", async () => {
    const seen: (Painel | null)[] = [];
    function Tela() {
      const [ref, painel] = useStsObject(Painel);
      seen.push(painel);
      return h("div", { ref }, ...conteudo);
    }
    const view = await mount(h(Tela));
    expect(seen.at(-1)).toBeInstanceOf(Painel);
    expect(log).toEqual(["criado", "entrou:Placar"]);
    await view.unmount();
    expect(log.at(-1)).toBe("saiu:true");
  });

  it("recusa classe que não é de stagescript.html", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(mount(h(Sts as any, { stsClass: Sprite }))).rejects.toThrow("precisa estender");
  });
});

describe("useStsEvent", () => {
  it("ouve com o listener do último render e para ao desmontar", async () => {
    const alvo = new Sprite();
    const ouvido: number[] = [];
    let soma!: (n: number) => void;
    function Ouvinte() {
      const [n, setN] = React.useState(1);
      soma = setN;
      useStsEvent(alvo, "ping", () => ouvido.push(n));
      return null;
    }
    const view = await mount(h(Ouvinte), true);
    alvo.dispatchEvent(new Event("ping"));
    await act(async () => soma(7));
    alvo.dispatchEvent(new Event("ping"));
    expect(ouvido).toEqual([1, 7]);
    await view.unmount();
    expect(alvo.hasEventListener("ping")).toBe(false);
  });

  it("aceita um ref preenchido por Sts", async () => {
    const got = vi.fn();
    function Tela() {
      const ref = React.useRef<Painel>(null);
      useStsEvent(ref, "ping", got);
      return h(Sts<Painel>, { stsClass: Painel, ref });
    }
    const view = await mount(h(Tela));
    Painel.prototype.dispatchEvent.call(
      (await import("stagescript")).Html.wrap(view.container.firstElementChild!),
      new Event("ping"),
    );
    expect(got).toHaveBeenCalledTimes(1);
  });
});

describe("regra de posse", () => {
  async function painel() {
    const ref = React.createRef<Painel>();
    await mount(h(Sts<Painel>, { stsClass: Painel, ref }, ...conteudo));
    return ref.current!;
  }

  it("não move, não remove e não troca o que o React criou", async () => {
    const p = await painel();
    const outro = new HtmlSprite();
    expect(() => p.removeChild(p.titulo!)).toThrow(ReactOwnershipError);
    expect(() => p.removeChildren()).toThrow("Regra de posse");
    expect(() => p.swapChildren(p.titulo!, p.area!)).toThrow("Regra de posse");
    expect(() => p.addChild(outro)).toThrow("pertence ao React");
    expect(() => outro.addChild(p.titulo!)).toThrow("foi criado pelo React");
    expect(() => (p.text = "x")).toThrow("Regra de posse");
    expect(() => (p.htmlText = "<b>x</b>")).toThrow("Regra de posse");
    // texto renderizado pelo React também é dele
    expect(() => (p.titulo!.text = "x")).toThrow("Regra de posse");
    expect(() => p.titulo!.appendText("x")).toThrow("Regra de posse");
    expect(p.element.children).toHaveLength(2);
    expect(p.titulo!.text).toBe("Placar");
  });

  it("num nó folha cedido, a classe gerencia os filhos que criou; ler e estilizar é livre", async () => {
    const p = await painel();
    const a = p.area!.addChild(new HtmlText());
    const b = p.area!.addChild(new HtmlText());
    a.text = "a";
    p.area!.setChildIndex(b, 0);
    p.area!.removeChild(a);
    expect(p.area!.numChildren).toBe(1);
    p.area!.removeChildren();
    p.area!.text = "livre";
    p.titulo!.x = 10;
    p.titulo!.addClass("forte");
    expect(p.titulo!.element.style.translate).toBe("10px 0px");
  });

  it("fora de árvores do React nada muda", async () => {
    const solto = new HtmlSprite();
    solto.addChild(new HtmlText());
    solto.removeChildren();
    expect(solto.numChildren).toBe(0);
  });
});
