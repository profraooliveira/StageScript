// @vitest-environment happy-dom
/** Nível 2: componentes React usados como objetos (`stagescript.react.ReactComponent`). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Event, HtmlSprite, run, Sprite } from "stagescript";
import { Sts, StsStage, ReactComponent } from "../src/react";
import { act, cleanup, compile, h, load, mount, React } from "./r-support";

afterEach(cleanup);

/** deixa os microtasks e o React terminarem */
const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

let renders = 0;
let mounted = 0;

function Lista({ itens = [], titulo = "", onSelect }: { itens?: string[]; titulo?: string; onSelect?: (i: number, n: string) => void }) {
  renders++;
  React.useEffect(() => {
    mounted++;
    return () => void mounted--;
  }, []);
  return h(
    "ul",
    { "data-titulo": titulo, "data-ouve": String(!!onSelect) },
    itens.map((item, i) => h("li", { key: item, onClick: () => onSelect?.(i, item) }, item)),
  );
}

const items = (element: Element) => [...element.querySelectorAll("li")].map((li) => li.textContent);

function page(): HtmlSprite {
  const host = new HtmlSprite();
  document.body.appendChild(host.element);
  return host;
}

describe("ReactComponent", () => {
  it("monta ao entrar no palco, re-renderiza uma vez por lote e desmonta ao sair", async () => {
    renders = mounted = 0;
    const host = page();
    const lista = new ReactComponent(Lista, { itens: ["a"] });
    await flush();
    expect([renders, mounted]).toEqual([0, 0]); // fora do palco não monta
    host.addChild(lista);
    await flush();
    expect(items(lista.element)).toEqual(["a"]);
    expect([renders, mounted]).toEqual([1, 1]);

    lista.props.itens = ["a", "b"];
    lista.props.titulo = "t";
    lista.setProps({ itens: ["x", "y", "z"] });
    await flush();
    expect(renders).toBe(2);
    expect(items(lista.element)).toEqual(["x", "y", "z"]);
    expect(lista.element.querySelector("ul")!.dataset.titulo).toBe("t");
    expect(Object.keys(lista.props)).toEqual(["itens", "titulo"]);

    host.removeChild(lista);
    await flush();
    expect(mounted).toBe(0);
    expect(lista.element.innerHTML).toBe("");
    host.addChild(lista); // volta a montar
    await flush();
    expect(items(lista.element)).toEqual(["x", "y", "z"]);

    lista.dispose();
    await flush();
    expect([mounted, host.numChildren]).toEqual([0, 0]);
    lista.props.itens = [];
    await flush();
    expect(mounted).toBe(0);
  });

  it("callbacks on… sem prop definida viram eventos AS3", async () => {
    const host = page();
    const lista = host.addChild(new ReactComponent(Lista, { itens: ["a", "b"] }));
    await flush();
    const ul = () => lista.element.querySelector("ul")!;
    expect(ul().dataset.ouve).toBe("false");
    const got: any[] = [];
    const listener = (e: any) => got.push([e.type, e.detail, e.target === lista]);
    lista.addEventListener("onSelect", listener);
    await flush();
    await act(async () => lista.element.querySelectorAll("li")[1]!.click());
    expect(got).toEqual([["onSelect", [1, "b"], true]]);

    const own = vi.fn();
    lista.props.onSelect = own; // a prop definida vence o evento
    await flush();
    await act(async () => lista.element.querySelector("li")!.click());
    expect(own).toHaveBeenCalledWith(0, "a");
    expect(got).toHaveLength(1);

    delete lista.props.onSelect;
    lista.removeEventListener("onSelect", listener);
    await flush();
    expect(ul().dataset.ouve).toBe("false");
  });

  it("removido de dentro de um efeito do React, desmonta sem erro", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    mounted = 0;
    const host = page();
    const lista = host.addChild(new ReactComponent(Lista));
    await flush();
    function Tira() {
      React.useLayoutEffect(() => void host.removeChild(lista), []);
      return null;
    }
    await mount(h(Tira));
    await flush();
    expect(mounted).toBe(0);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("sobrepõe um StsStage e sai junto com ele", async () => {
    mounted = 0;
    let lista!: ReactComponent;
    const view = await mount(
      h(StsStage<Sprite>, {
        documentClass: Sprite,
        onReady: (stage) => void (lista = new ReactComponent(Lista, { itens: ["no palco"] }).overlay(stage, 10, 20)),
      }),
      true,
    );
    await flush();
    expect(view.container.querySelectorAll("li")).toHaveLength(1);
    expect(mounted).toBe(1);
    expect([lista.x, lista.y, lista.element.style.position]).toEqual([10, 20, "absolute"]);
    await view.unmount();
    await flush();
    expect(mounted).toBe(0);
    const headless = run(Sprite, null);
    expect(() => new ReactComponent(Lista).overlay(headless.stage)).toThrow("canvas");
    headless.stop();
  });

  it("dentro dele vale a regra de posse", async () => {
    const lista = page().addChild(new ReactComponent(Lista, { itens: ["a"] }));
    await flush();
    expect(() => lista.addChild(new HtmlSprite())).toThrow("Regra de posse");
    expect(() => lista.removeChildren()).toThrow("Regra de posse");
  });

  it("é usável em .sts, com componente importado por caminho relativo e por pacote", async () => {
    const sources = {
      "app/Main.sts": `package app {
  import stagescript.events.Event;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlEvent;
  import stagescript.react.ReactComponent;
  import { Lista } from "./ui/Lista";
  import { Selo } from "selos";

  public class Main extends HtmlSprite {
    public var lista:ReactComponent;
    public var escolhido:String = "";

    public function Main() {
      addEventListener(Event.ADDED_TO_STAGE, iniciar);
    }

    private function iniciar(e:Event):void {
      lista = new ReactComponent(Lista, { itens: ["um"] });
      lista.addEventListener("onSelect", escolher);
      addChild(lista);
      addChild(new ReactComponent(Selo, { titulo: "selo" }));
    }

    private function escolher(e:HtmlEvent):void {
      escolhido = e.detail[1];
      lista.props.itens = ["um", "dois"];
    }
  }
}`,
    };
    const options = { globals: { "stagescript/react": "StsReact", "./ui/Lista": "Minha", selos: "Selos" } };
    const Main = load(sources, "app/Main.sts", options, { Minha: { Lista }, Selos: { Selo: Lista } });
    const main = new Main();
    document.body.appendChild(main.element);
    await flush();
    expect(items(main.element)).toEqual(["um"]);
    await act(async () => main.element.querySelector("li").click());
    await flush();
    expect(main.escolhido).toBe("um");
    expect(items(main.element)).toEqual(["um", "dois"]);

    const esm = compile(sources, "app/Main.sts", { format: "esm" });
    expect(esm.code).toContain('from "stagescript/react"');
    expect(esm.code).toContain('from "./ui/Lista"');
  });

  it("caminho relativo de outra pasta passa a partir do arquivo de entrada", () => {
    const result = compile(
      {
        "app/Main.sts": `package app {
  import ui.Caixa;
  public class Main { public var caixa:Caixa = new Caixa(); }
}`,
        "ui/Caixa.sts": `package ui {
  import { Lista } from "../comum/Lista";
  public class Caixa { public var lista:* = Lista; }
}`,
      },
      "app/Main.sts",
      { format: "esm" },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('from "../comum/Lista"');
  });

  it("sts-class num nó do React liga uma subclasse sem argumentos", async () => {
    class Vazia extends ReactComponent {}
    const ref = React.createRef<Vazia>();
    await mount(h(Sts<Vazia>, { stsClass: Vazia, ref }));
    expect(ref.current!._component).toBeNull();
    ref.current!.dispatchEvent(new Event("x"));
  });
});
