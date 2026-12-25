// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Html } from "../src/html/Html";
import { HtmlObject } from "../src/html/HtmlObject";
import { HtmlSprite } from "../src/html/HtmlSprite";
import { HtmlButton } from "../src/html/HtmlButton";
import { HtmlDocument } from "../src/html/HtmlDocument";
import { HtmlImage } from "../src/html/HtmlImage";
import { HtmlInput } from "../src/html/HtmlInput";
import { HtmlSelect } from "../src/html/HtmlSelect";
import { HtmlForm } from "../src/html/HtmlForm";
import { HtmlText } from "../src/html/HtmlText";
import { HtmlList } from "../src/html/HtmlList";
import { HtmlStage } from "../src/html/HtmlStage";
import { registerClass } from "../src/utils/registerClass";
import { getDefinitionByName } from "../src/utils/getDefinitionByName";
import { getQualifiedClassName } from "../src/utils/getQualifiedClassName";
import { Event } from "../src/events/Event";
import { MouseEvent } from "../src/events/MouseEvent";
import { KeyboardEvent } from "../src/events/KeyboardEvent";
import { FocusEvent } from "../src/events/FocusEvent";

const page = (html: string): void => { document.body.innerHTML = html; };
const el = (selector: string): HTMLElement => document.querySelector(selector)!;
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const log: string[] = [];

class Hero extends HtmlSprite {
  btnStart!: HtmlButton;
  life!: HtmlText;
  untouched = 3;
  stageInConstructor: unknown;
  constructor() {
    super(); // como o código vindo de .sts: sem repassar o elemento
    this.stageInConstructor = this.stage;
    this.addEventListener(Event.ADDED_TO_STAGE, () => log.push(`added:${this.btnStart?.name}`));
    this.addEventListener(Event.REMOVED_FROM_STAGE, () => log.push("removed"));
  }
}
registerClass("game.Hero", Hero);

afterEach(async () => {
  page("");
  await tick(5); // o MutationObserver é assíncrono
  log.length = 0;
});

describe("mapeamento e identidade", () => {
  it("mapeia por tag e devolve sempre o mesmo wrapper", () => {
    page(`<div></div><img><button></button><textarea></textarea><select></select><form></form><h2></h2><ol></ol><table></table>`);
    const expected = [HtmlSprite, HtmlImage, HtmlButton, HtmlInput, HtmlSelect, HtmlForm, HtmlText, HtmlList, HtmlObject];
    Array.from(document.body.children).forEach((node, i) => {
      expect(Html.wrap(node).constructor).toBe(expected[i]);
      expect(Html.wrap(node)).toBe(Html.wrap(node));
    });
    expect(Html.document).toBeInstanceOf(HtmlDocument);
    expect(Html.get("img")).toBe(Html.all("img")[0]);
    expect(Html.get("#nada")).toBeNull();
  });

  it("Html.map troca por tag e por seletor, o mais específico vencendo", () => {
    class A extends HtmlSprite {}
    class B extends HtmlSprite {}
    class C extends HtmlSprite {}
    Html.map("section", A);
    Html.map("#x", C);
    Html.map("section.card", B);
    page(`<section></section><section class="card"></section><section class="card" id="x"></section>`);
    expect(Array.from(document.body.children, (n) => Html.wrap(n).constructor)).toEqual([A, B, C]);
    for (const s of ["section", "#x", "section.card"]) Html.unmap(s);
    page(`<section></section>`);
    expect(Html.wrap(el("section")).constructor).toBe(HtmlSprite);
    expect(() => Html.map("div[", A)).toThrow();
  });
});

describe("herança, sts-class e instâncias nomeadas", () => {
  it("attachAll liga a classe, preenche os nomes e só então dispara ADDED_TO_STAGE", () => {
    page(`<div id="hero" sts-class="game.Hero"><p sts-name="life"></p><span><button id="btnStart"></button></span></div>`);
    const [hero] = Html.attachAll() as Hero[];
    expect(hero).toBeInstanceOf(Hero);
    expect(hero!.element).toBe(el("#hero"));
    expect(Html.wrap(el("#hero"))).toBe(hero);
    expect(hero!.btnStart).toBe(Html.get("#btnStart"));
    expect(hero!.life).toBeInstanceOf(HtmlText);
    expect(hero!.untouched).toBe(3);
    expect(hero!.stageInConstructor).toBeNull();
    expect(hero!.stage).toBe(Html.document);
    expect(log).toEqual(["added:btnStart"]);
    Html.attachAll();
    expect(log).toHaveLength(1);
  });

  it("new Hero() cria o próprio elemento; addChild/removeChild disparam o ciclo de vida", () => {
    const hero = new Hero();
    expect(hero.element.tagName).toBe("DIV");
    expect(hero.stage).toBeNull();
    hero.htmlText = `<button id="btnStart"></button>`;
    Html.document.addChild(hero);
    expect(log).toEqual(["added:btnStart"]);
    Html.document.removeChild(hero);
    expect(log).toEqual(["added:btnStart", "removed"]);
    expect(hero.stage).toBeNull();
  });

  it("static tagName, Html.create com props e remoção feita por fora (MutationObserver)", async () => {
    class Card extends HtmlSprite { static tagName = "article"; }
    const card = Html.create(Card, { x: 5, name: "c1" });
    expect(card.element.tagName).toBe("ARTICLE");
    expect(card.x).toBe(5);
    expect(Html.create("button")).toBeInstanceOf(HtmlButton);
    const hero = Html.create(Hero);
    document.body.appendChild(hero.element);
    await tick(5);
    hero.element.remove();
    await tick(5);
    expect(log.filter((l) => l === "removed")).toHaveLength(1);
  });

  it("reflexão e erros", () => {
    expect(getDefinitionByName("game::Hero")).toBe(Hero);
    expect(getQualifiedClassName(new Hero())).toBe("game::Hero");
    expect(getQualifiedClassName(Html.document)).toBe("html::HtmlDocument");
    expect([getQualifiedClassName(1), getQualifiedClassName("a"), getQualifiedClassName(null)]).toEqual(["int", "String", "null"]);
    expect(() => getDefinitionByName("x.Nada")).toThrow(ReferenceError);
    page(`<div sts-class="x.Nada"></div>`);
    expect(() => Html.attachAll()).toThrow(ReferenceError);
  });
});

describe("propriedades de DisplayObject sobre CSS", () => {
  it("usa translate/rotate/scale sem destruir o estilo existente", () => {
    page(`<div style="color: red; transform: skewX(5deg)"></div>`);
    const s = Html.wrap(el("div"));
    s.x = 10; s.y = 20; s.rotation = 270; s.scaleX = 2; s.alpha = 0.5;
    expect([s.x, s.y, s.rotation, s.scaleX, s.scaleY, s.alpha]).toEqual([10, 20, -90, 2, 1, 0.5]);
    expect(s.style.transform).toBe("skewX(5deg)");
    expect(s.style.color).toBe("red");
    expect(s.style.translate).toBe("10px 20px");
    s.visible = false;
    expect(s.visible).toBe(false);
    s.visible = true;
    expect(s.visible).toBe(true);
    expect(s.style.color).toBe("red");
    s.addClass("a"); s.toggleClass("b");
    expect(s.className).toBe("a b");
    s.setAttribute("data-hp", 3);
    expect(s.data.hp).toBe("3");
  });

  it("converte coordenadas, limites e hit test (com escala)", () => {
    page(`<div></div>`);
    const node = el("div");
    Object.defineProperty(node, "offsetWidth", { value: 100 });
    Object.defineProperty(node, "offsetHeight", { value: 50 });
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue({ left: 30, top: 40 } as DOMRect);
    const s = Html.wrap(node);
    s.scaleX = 2;
    expect(s.width).toBe(200);
    expect(s.localToGlobal({ x: 10, y: 10 })).toMatchObject({ x: 50, y: 50 });
    expect(s.globalToLocal({ x: 50, y: 50 })).toMatchObject({ x: 10, y: 10 });
    expect(s.getBounds()).toMatchObject({ x: 30, y: 40, width: 200, height: 50 });
    expect(s.hitTestPoint(229, 41)).toBe(true);
    expect(s.hitTestPoint(231, 41, true)).toBe(false);
    document.dispatchEvent(new window.MouseEvent("mousemove", { clientX: 50, clientY: 50 }));
    expect([s.mouseX, s.mouseY]).toEqual([10, 10]);
  });
});

describe("eventos", () => {
  it("instala o listener nativo sob demanda e remove quando ninguém ouve", () => {
    const button = Html.create("button");
    const add = vi.spyOn(button.element, "addEventListener");
    const remove = vi.spyOn(button.element, "removeEventListener");
    expect(add).not.toHaveBeenCalled();
    const a = vi.fn(), b = vi.fn();
    button.addEventListener(MouseEvent.CLICK, a);
    button.addEventListener(MouseEvent.CLICK, b, true);
    expect(add).toHaveBeenCalledTimes(1);
    button.removeEventListener(MouseEvent.CLICK, a);
    expect(remove).not.toHaveBeenCalled();
    button.removeEventListener(MouseEvent.CLICK, b, true);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("segue captura/alvo/bolha com wrappers, uma única vez, e propaga preventDefault", () => {
    page(`<div id="outer"><a id="inner" href="#"></a></div>`);
    const outer = Html.wrap(el("#outer"));
    const inner = Html.wrap(el("#inner"));
    const seen: string[] = [];
    const record = (tag: string) => (e: MouseEvent) => {
      expect(e).toBeInstanceOf(MouseEvent);
      expect(e.target).toBe(inner);
      seen.push(`${tag}:${(e.currentTarget as HtmlObject).name || "body"}:${e.eventPhase}`);
      e.preventDefault();
    };
    Html.document.addEventListener(MouseEvent.CLICK, record("d"));
    outer.addEventListener(MouseEvent.CLICK, record("c"), true);
    outer.addEventListener(MouseEvent.CLICK, record("b"));
    inner.addEventListener(MouseEvent.CLICK, record("t"));
    const native = new window.MouseEvent("click", { bubbles: true, cancelable: true });
    inner.element.dispatchEvent(native as any);
    expect(seen).toEqual(["c:outer:1", "t:inner:2", "b:outer:3", "d:body:3"]);
    expect(native.defaultPrevented).toBe(true);
  });

  it("teclado, foco, change sem duplicar e evento com nome do DOM", () => {
    page(`<form><input id="t"><input id="c" type="checkbox"></form>`);
    const form = Html.wrap(el("form"));
    const got: any[] = [];
    for (const type of [KeyboardEvent.KEY_DOWN, FocusEvent.FOCUS_IN, Event.CHANGE, "submit"]) {
      form.addEventListener(type, (e: Event) => got.push(e));
    }
    const input = el("#t");
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "a", keyCode: 65, bubbles: true } as any) as any);
    input.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }) as any);
    for (const node of [input, el("#c")]) {
      node.dispatchEvent(new window.Event("input", { bubbles: true }) as any);
      node.dispatchEvent(new window.Event("change", { bubbles: true }) as any);
    }
    (form as HtmlForm).element.dispatchEvent(new window.Event("submit", { bubbles: true }) as any);
    expect(got.map((e) => e.type)).toEqual(["keyDown", "focusIn", "change", "change", "submit"]);
    expect(got[0]).toMatchObject({ keyCode: 65, charCode: 97 });
    expect(got[1]).toBeInstanceOf(FocusEvent);
  });

  it("exceção num listener de ENTER_FRAME não para o laço da página", async () => {
    page(`<img><img>`);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const [a, b] = Array.from(document.querySelectorAll("img"), (e) => Html.wrap(e));
    const bad = () => {
      throw new Error("boom");
    };
    const frame = vi.fn();
    Html.document.frameRate = 100;
    a!.addEventListener(Event.ENTER_FRAME, bad);
    b!.addEventListener(Event.ENTER_FRAME, frame);
    await tick(80);
    a!.removeEventListener(Event.ENTER_FRAME, bad);
    b!.removeEventListener(Event.ENTER_FRAME, frame);
    expect(frame.mock.calls.length).toBeGreaterThan(1);
    expect(error.mock.calls.length).toBeGreaterThan(1);
    error.mockRestore();
  });

  it("COMPLETE, RESIZE e ENTER_FRAME", async () => {
    page(`<img>`);
    const complete = vi.fn(), resize = vi.fn(), frame = vi.fn();
    const img = Html.wrap(el("img"));
    img.addEventListener(Event.COMPLETE, complete);
    img.element.dispatchEvent(new window.Event("load") as any);
    Html.document.addEventListener(Event.RESIZE, resize);
    window.dispatchEvent(new window.Event("resize") as any);
    expect([complete.mock.calls.length, resize.mock.calls.length]).toEqual([1, 1]);
    Html.document.frameRate = 100;
    img.addEventListener(Event.ENTER_FRAME, frame);
    await tick(80);
    expect(frame.mock.calls.length).toBeGreaterThan(1);
    img.removeEventListener(Event.ENTER_FRAME, frame);
    const count = frame.mock.calls.length;
    await tick(40);
    expect(frame.mock.calls.length).toBe(count);
    Html.document.removeEventListener(Event.RESIZE, resize);
  });
});

describe("lista de exibição e classes específicas", () => {
  it("opera sobre os filhos do DOM com os erros do AS3", () => {
    const box = new HtmlSprite(), a = new HtmlSprite(), b = new HtmlSprite();
    b.name = "b";
    box.addChild(a);
    box.addChildAt(b, 0);
    expect([box.numChildren, box.getChildAt(0), box.getChildByName("b"), box.getChildIndex(a)]).toEqual([2, b, b, 1]);
    box.addChild(b);
    expect(box.getChildAt(1)).toBe(b);
    box.setChildIndex(b, 0);
    box.swapChildrenAt(0, 1);
    expect(box.getChildAt(0)).toBe(a);
    expect(a.parent).toBe(box);
    expect(box.contains(a)).toBe(true);
    expect(box.querySelector("#b")).toBe(b);
    expect(() => box.getChildAt(2)).toThrow(RangeError);
    expect(() => box.addChild(box)).toThrow(Error);
    expect(() => a.addChild(box)).toThrow(Error);
    expect(() => box.addChild(null as any)).toThrow(TypeError);
    box.removeChildren();
    expect(box.numChildren).toBe(0);
    expect(() => box.removeChild(a)).toThrow(Error);
  });

  it("select, form, lista, texto e html-stage", () => {
    page(`<form><input name="q" value="1"></form><select></select><ul></ul><p></p><html-stage width="320" height="200"></html-stage>`);
    expect((Html.get("form") as HtmlForm).getData()).toEqual({ q: "1" });
    const select = Html.get<HtmlSelect>("select")!;
    select.addItem("Um", "1");
    select.addItem("Dois", "2");
    select.selectedIndex = 1;
    expect(select.selectedItem).toEqual({ label: "Dois", data: "2" });
    const list = Html.get<HtmlList>("ul")!;
    list.addItem("x");
    expect([list.length, list.getItemAt(0).text]).toEqual([1, "x"]);
    const p = Html.get<HtmlText>("p")!;
    p.textColor = 0xff8800;
    expect(p.textColor).toBe(0xff8800);
    const host = Html.get<HtmlStage>("html-stage")!;
    expect(host).toBeInstanceOf(HtmlStage);
    const stage = host.displayStage;
    expect(host.displayStage).toBe(stage);
    expect([stage.stageWidth, stage.stageHeight]).toEqual([320, 200]);
  });
});
