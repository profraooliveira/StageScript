import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorEvent } from "../src/events/ErrorEvent";
import { Event } from "../src/events/Event";
import { FocusEvent } from "../src/events/FocusEvent";
import { IOErrorEvent } from "../src/events/IOErrorEvent";
import { KeyboardEvent } from "../src/events/KeyboardEvent";
import { MouseEvent } from "../src/events/MouseEvent";
import { ProgressEvent } from "../src/events/ProgressEvent";
import { TextEvent } from "../src/events/TextEvent";
import { TimerEvent } from "../src/events/TimerEvent";
import { AS3Error } from "../src/errors/AS3Error";
import { Timer } from "../src/utils/Timer";
import { getQualifiedClassName } from "../src/utils/getQualifiedClassName";
import { getQualifiedSuperclassName } from "../src/utils/getQualifiedSuperclassName";

describe("eventos: clone e texto", () => {
  it.each([
    ["TextEvent", new TextEvent("link", true, true, "oi"), ['text="oi"']],
    ["ErrorEvent", new ErrorEvent("error", true, true, "ruim", 7), ['text="ruim"']],
    ["IOErrorEvent", new IOErrorEvent("ioError", true, true, "disco", 2032), ['text="disco"']],
    ["FocusEvent", new FocusEvent("focusIn", true, true, "outro", true, 9), ['relatedObject="outro"', "shiftKey=true", "keyCode=9"]],
    ["KeyboardEvent", new KeyboardEvent("keyDown", true, true, 97, 65, 1, true, true, true), ["charCode=97", "keyCode=65", "keyLocation=1", "ctrlKey=true", "altKey=true", "shiftKey=true"]],
    ["ProgressEvent", new ProgressEvent("progress", true, true, 3, 9), ["bytesLoaded=3", "bytesTotal=9"]],
    ["TimerEvent", new TimerEvent("timer", true, true), []],
    ["MouseEvent", new MouseEvent("click", true, true, 1, 2, null, true, false, true, true, 3), ["localX=1", "localY=2", "ctrlKey=true", "shiftKey=true", "delta=3"]],
  ] as Array<[string, Event, string[]]>)("%s.clone() conserva a classe e os campos", (nome, evento, partes) => {
    const copia = evento.clone();
    expect(copia).not.toBe(evento);
    expect(copia.constructor).toBe(evento.constructor);
    expect({ ...copia }).toEqual({ ...evento });
    expect(String(copia).startsWith(`[${nome} type="${evento.type}" bubbles=true cancelable=true`)).toBe(true);
    for (const parte of partes) expect(String(copia)).toContain(parte);
  });

  it("MouseEvent sem alvo não inventa posição no palco; a definida pelo palco é clonada", () => {
    const e = new MouseEvent("click", true, false, 1, 2);
    expect(e.stageX).toBeNaN();
    e.stageX = 10;
    e.stageY = 20;
    const c = e.clone();
    expect([c.stageX, c.stageY]).toEqual([10, 20]);
  });

  it("preventDefault só vale em evento cancelável", () => {
    const fixo = new Event("a");
    const cancelavel = new Event("a", false, true);
    fixo.preventDefault();
    cancelavel.preventDefault();
    expect([fixo.isDefaultPrevented(), cancelavel.isDefaultPrevented()]).toEqual([false, true]);
  });
});

describe("Timer: validação e mudanças em andamento", () => {
  afterEach(() => vi.useRealTimers());

  it("delay negativo, infinito ou NaN é RangeError", () => {
    for (const d of [-1, Infinity, NaN]) expect(() => new Timer(d)).toThrow(RangeError);
    const t = new Timer(10);
    expect(() => (t.delay = -1)).toThrow(RangeError);
    expect(t.delay).toBe(10);
  });

  it("mudar delay rodando reinicia o intervalo; reset zera a contagem", () => {
    vi.useFakeTimers();
    const t = new Timer(100);
    t.start();
    vi.advanceTimersByTime(250);
    expect(t.currentCount).toBe(2);
    t.delay = 10;
    vi.advanceTimersByTime(30);
    expect([t.currentCount, t.running]).toEqual([5, true]);
    t.reset();
    vi.advanceTimersByTime(100);
    expect([t.currentCount, t.running]).toEqual([0, false]);
  });

  it("reduzir repeatCount para o que já foi contado para o timer", () => {
    vi.useFakeTimers();
    const t = new Timer(10);
    t.start();
    vi.advanceTimersByTime(30);
    t.repeatCount = 2;
    expect([t.running, t.repeatCount, t.currentCount]).toEqual([false, 2, 3]);
  });
});

describe("nomes de classes e erros", () => {
  it("getQualifiedClassName distingue valores sem classe registrada", () => {
    class Local {}
    expect([undefined, 1.5, 2 ** 31, true, {}, [], () => 1, Local, new Local()].map(getQualifiedClassName))
      .toEqual(["void", "Number", "Number", "Boolean", "Object", "Array", "Function", "Local", "Local"]);
  });

  it("getQualifiedSuperclassName devolve null onde não há superclasse", () => {
    class Base {}
    class Filha extends Base {}
    expect(getQualifiedSuperclassName(new Filha())).toBe("Base");
    expect(getQualifiedSuperclassName(Filha)).toBe("Base");
    for (const valor of [null, undefined, Object, {}]) expect(getQualifiedSuperclassName(valor)).toBeNull();
  });

  it("AS3Error guarda a mensagem como texto, o errorID inteiro e a pilha", () => {
    const e = new AS3Error(42, 7.9);
    expect([e.message, e.errorID]).toEqual(["42", 7]);
    expect(e.getStackTrace()).toContain("42");
    e.stack = undefined;
    expect(e.getStackTrace()).toBe("Error: 42");
  });
});
