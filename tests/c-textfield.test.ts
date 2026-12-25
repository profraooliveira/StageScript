import { describe, expect, it, vi } from "vitest";
import { Event } from "../src/events/Event";
import { TextField } from "../src/text/TextField";
import { TextFieldAutoSize } from "../src/text/TextFieldAutoSize";
import { TextFormat } from "../src/text/TextFormat";

describe("TextField sem DOM", () => {
  it("text, appendText, length e tamanho", () => {
    const t = new TextField();
    expect([t.width, t.height, t.textWidth, t.textHeight]).toEqual([100, 100, 0, 0]);
    t.text = "abc";
    t.appendText("de");
    expect([t.text, t.length]).toEqual(["abcde", 5]);
    expect(t.textWidth).toBeCloseTo(5 * 12 * 0.55);
    t.width = 200;
    expect([t.width, t.scaleX]).toEqual([200, 1]);
  });

  it("formatos", () => {
    const t = new TextField();
    t.defaultTextFormat = new TextFormat("Arial", 20);
    t.text = "ola mundo";
    t.setTextFormat(new TextFormat(null, null, 0xff0000, true), 0, 3);
    expect(t.getTextFormat(0, 3)).toMatchObject({ font: "Arial", size: 20, color: 0xff0000, bold: true });
    expect(t.getTextFormat().color).toBeNull();
    t.textColor = 0x00ff00;
    expect(t.getTextFormat().color).toBe(0x00ff00);
    expect(t.getTextFormat(0).bold).toBe(true);
  });

  it("htmlText simples", () => {
    const t = new TextField();
    t.htmlText = '<p>a <b>b</b> &amp; <font color="#FF0000" size="30">c</font></p><p>d<br/>e</p>';
    expect(t.text).toBe("a b & c\nd\ne");
    expect(t.getTextFormat(2).bold).toBe(true);
    expect(t.getTextFormat(6)).toMatchObject({ color: 0xff0000, size: 30 });
    expect(t.htmlText).toContain("<b>b</b>");
    expect(t.numLines).toBe(3);
  });

  it("autoSize e wordWrap", () => {
    const t = new TextField();
    t.autoSize = TextFieldAutoSize.RIGHT;
    t.x = 100;
    t.text = "1234567890";
    expect(t.width).toBeCloseTo(70);
    expect(t.x + t.width).toBeCloseTo(104); // borda direita fixa
    const w = new TextField();
    w.width = 50;
    w.wordWrap = true;
    w.autoSize = TextFieldAutoSize.LEFT;
    w.text = "aaaa bbbb cccc";
    expect(w.numLines).toBe(3);
    expect(w.height).toBeCloseTo(3 * 12 * 1.15 + 4);
  });

  it("entrada do usuário respeita restrict e maxChars", () => {
    const t = new TextField();
    t.type = "input";
    t.restrict = "A-Z^Q";
    t.maxChars = 3;
    const changed = vi.fn();
    t.addEventListener(Event.CHANGE, changed);
    t._userInput("aAQBCD");
    expect(t.text).toBe("ABC");
    expect(changed).toHaveBeenCalledTimes(1);
    t.text = "texto livre";
    expect(t.text).toBe("texto livre");
  });

  it("desenha as linhas no contexto", () => {
    const t = new TextField();
    t.text = "a\nb";
    t.background = t.border = true;
    const calls: unknown[][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key) => target[key as string] ?? ((...args: unknown[]) => calls.push([key, ...args])),
    }) as unknown as CanvasRenderingContext2D;
    t._renderSelf(ctx);
    expect(calls.filter((c) => c[0] === "fillText").map((c) => c[1])).toEqual(["a", "b"]);
  });
});

describe("TextField: cursor", () => {
  it("mostra cursor de texto quando selecionável ou de entrada", () => {
    const t = new TextField();
    expect(t._cursor()).toBe("text");
    t.selectable = false;
    expect(t._cursor()).toBeNull();
    t.type = "input";
    expect(t._cursor()).toBe("text");
  });
});
