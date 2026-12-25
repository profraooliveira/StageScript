// @vitest-environment happy-dom
/** Regressões de `stagescript/react`: detecção de componente, `.sts` compilado no nível 1, posse e StrictMode. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Html, HtmlSelect } from "stagescript";
import { Sts, StsStage, ReactOwnershipError } from "../src/react";
import { act, cleanup, compile, h, load, mount, React } from "./r-support";

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
});

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

describe("detecção de classe componente", () => {
  it("um `react.Component` do usuário não é o componente do runtime", () => {
    const result = compile({
      "react/Component.sts": `package react { public class Component {} }`,
      "Main.sts": `package {
  import react.Component;
  public class Main extends Component {
    public var state:String = "ok";
    public var props:int;
  }
}`,
    });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(result.code).not.toContain("__stsFields");
  });
});

describe("nível 1 com `.sts` compilado", () => {
  it("StsStage recebe um documentClass vindo de `.sts`", async () => {
    const Main = load({
      "Main.sts": `package {
  import stagescript.display.Sprite;
  import stagescript.events.Event;

  public class Main extends Sprite {
    public var entrou:Boolean = false;

    public function Main() {
      addEventListener(Event.ADDED_TO_STAGE, function(e:Event):void { entrou = true; });
    }
  }
}`,
    });
    let root: any;
    const view = await mount(h(StsStage as any, { documentClass: Main, onReady: (_: unknown, r: unknown) => (root = r) }), true);
    expect(root).toBeInstanceOf(Main);
    expect(root.entrou).toBe(true);
    expect(view.container.querySelectorAll("canvas")).toHaveLength(1);
  });

  it("Sts recebe um stsClass vindo de `.sts`", async () => {
    const Painel = load({
      "Painel.sts": `package {
  import stagescript.events.Event;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlText;

  public class Painel extends HtmlSprite {
    public var titulo:HtmlText;
    public var lido:String;

    public function Painel() {
      addEventListener(Event.ADDED_TO_STAGE, function(e:Event):void { lido = titulo.text; });
    }
  }
}`,
    }, "Painel.sts");
    const ref = React.createRef<any>();
    await mount(h(Sts as any, { stsClass: Painel, ref }, h("h2", { id: "titulo" }, "Placar")), true);
    expect(ref.current).toBeInstanceOf(Painel);
    expect(ref.current.lido).toBe("Placar");
  });
});

describe("regra de posse no HtmlSelect", () => {
  // o `<select>` do happy-dom é um Proxy cujo `Object.keys` omite as propriedades `__react*`;
  // o navegador as lista. Devolve a elas a visibilidade que têm numa página real.
  function exposeReactKeys(): void {
    const keys = Object.keys;
    vi.spyOn(Object, "keys").mockImplementation((target: any) => {
      if (target?.localName !== "select" || !target.firstElementChild) return keys(target);
      const names = keys(target.firstElementChild).filter((k) => k.startsWith("__react"));
      return [...keys(target), ...names.filter((name) => name in target)];
    });
  }

  async function select(...options: string[]) {
    const children = options.map((o) => h("option", { key: o }, o));
    await mount(h("div", null, h("select", null, ...children)));
    return Html.wrap(document.querySelector("select")!) as HtmlSelect;
  }

  it("opções do React: não acrescenta, não remove e não esvazia", async () => {
    exposeReactKeys();
    const s = await select("a", "b");
    expect(s).toBeInstanceOf(HtmlSelect);
    expect(() => s.addItem("c")).toThrow(ReactOwnershipError);
    expect(() => s.removeItemAt(0)).toThrow("foi criado pelo React");
    expect(() => s.removeAll()).toThrow(ReactOwnershipError);
    expect(s.length).toBe(2);
  });

  it("select vazio é um nó folha: a classe gerencia as opções", async () => {
    const s = await select();
    s.addItem("x");
    s.addItem("y");
    s.removeItemAt(0);
    expect(s.length).toBe(1);
    s.removeAll();
    expect(s.length).toBe(0);
  });
});

describe("ReactComponent criado por uma classe dentro de <Sts>", () => {
  const Selo = () => h("b", null, "selo");

  function sources() {
    return load(
      {
        "Painel.sts": `package {
  import stagescript.html.HtmlSprite;
  import stagescript.react.ReactComponent;
  import { Selo } from "selos";

  public class Painel extends HtmlSprite {
    public function Painel() {
      addChild(new ReactComponent(Selo));
    }
  }
}`,
      },
      "Painel.sts",
      { globals: { "stagescript/react": "StsReact", selos: "Selos" } },
      { Selos: { Selo } },
    );
  }

  it("StrictMode: uma cópia na página, e nenhuma depois de desmontar", async () => {
    const view = await mount(h(Sts as any, { stsClass: sources() }), true);
    await flush();
    expect(view.container.firstElementChild!.children).toHaveLength(1);
    expect(view.container.querySelectorAll("b")).toHaveLength(1);
    await view.unmount();
    expect(document.querySelectorAll("b")).toHaveLength(0);
  });
});
