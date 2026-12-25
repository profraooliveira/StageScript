// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Html } from "../src/html/Html";
import { HtmlComponent } from "../src/html/HtmlComponent";
import type { HtmlEvent } from "../src/html/HtmlEvent";

class XDialog extends HTMLElement {
  title2 = "sem título";
  opened = 0;
  open(times: number): number {
    this.opened += times;
    this.dispatchEvent(new CustomEvent("dialog-open", { detail: { opened: this.opened }, bubbles: true, cancelable: true }));
    return this.opened;
  }
}

class Dialogo extends HtmlComponent<XDialog> {
  static tagName = "x-dialog";
}

describe("componentes de bibliotecas", () => {
  it("toda tag com hífen é HtmlComponent; ready espera a definição", async () => {
    const early = Html.create<HtmlComponent<XDialog>>("x-dialog");
    expect(early.constructor).toBe(HtmlComponent);
    // no happy-dom `upgrade()` é inócuo: só nós já conectados são atualizados no `define`
    document.body.appendChild(early.element);
    let done = false;
    const ready = early.ready.then((c) => ((done = true), c));
    await Promise.resolve();
    expect(done).toBe(false);
    customElements.define("x-dialog", XDialog);
    expect(await ready).toBe(early);
    expect(early.native).toBeInstanceOf(XDialog);
    expect(early.call("open", 1)).toBe(1);
  });

  it("native, call, get, set", () => {
    const c = Html.create<HtmlComponent<XDialog>>("x-dialog");
    expect(c.call<number>("open", 2)).toBe(2);
    expect(c.native.opened).toBe(2);
    c.set("title2", "Olá");
    expect(c.get("title2")).toBe("Olá");
    expect(() => c.call("nada")).toThrow(TypeError);
  });

  it("recebe CustomEvent com detail e nativeEvent; preventDefault chega à lib", () => {
    const c = Html.create<HtmlComponent<XDialog>>("x-dialog");
    Html.document.addChild(c);
    let got: HtmlEvent | undefined;
    let bubbled = 0;
    c.addEventListener("dialog-open", (e: HtmlEvent) => { got = e; e.preventDefault(); });
    Html.document.addEventListener("dialog-open", () => bubbled++);
    let native: globalThis.Event | undefined;
    c.element.addEventListener("dialog-open", (e) => (native = e));
    c.native.open(3);
    expect(got!.detail).toEqual({ opened: 3 });
    expect(got!.nativeEvent).toBe(native);
    expect(got!.target).toBe(c);
    expect(native!.defaultPrevented).toBe(true);
    expect(bubbled).toBe(1);
    // nomes que colidem com tipos AS3 também chegam
    let complete = 0;
    c.addEventListener("complete", () => complete++);
    c.element.dispatchEvent(new CustomEvent("complete"));
    expect(complete).toBe(1);
  });

  it("extensão com Html.map e new cria o elemento", () => {
    Html.map("x-dialog", Dialogo);
    const d = new Dialogo();
    expect(d.element.localName).toBe("x-dialog");
    expect(d.call("open", 1)).toBe(1);
    const node = document.createElement("x-dialog");
    expect(Html.wrap(node)).toBeInstanceOf(Dialogo);
    Html.unmap("x-dialog");
  });

  it("embrulha nós criados por frameworks (soltos ou de outro documento)", () => {
    const other = document.implementation.createHTMLDocument("x");
    for (const node of [document.createElement("div"), other.createElement("button")]) {
      const w = Html.wrap(node);
      expect(w.element).toBe(node);
      expect(Html.wrap(node)).toBe(w);
    }
  });
});
