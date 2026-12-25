import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimerEvent } from "../src/events/TimerEvent";
import { Keyboard } from "../src/ui/Keyboard";
import { Mouse } from "../src/ui/Mouse";
import { MouseCursor } from "../src/ui/MouseCursor";
import { Dictionary, __key } from "../src/utils/Dictionary";
import { getTimer } from "../src/utils/getTimer";
import { Timer } from "../src/utils/Timer";

describe("Timer", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("repeatCount, TIMER_COMPLETE, stop e reset", () => {
    const t = new Timer(100, 3);
    let ticks = 0, done = 0;
    t.addEventListener(TimerEvent.TIMER, () => ticks++);
    t.addEventListener(TimerEvent.TIMER_COMPLETE, () => done++);
    t.start();
    t.start();
    vi.advanceTimersByTime(100);
    t.stop();
    vi.advanceTimersByTime(500);
    expect([ticks, t.currentCount, t.running]).toEqual([1, 1, false]);
    t.start();
    vi.advanceTimersByTime(1000);
    expect([ticks, done, t.currentCount, t.running]).toEqual([3, 1, 3, false]);
    t.reset();
    expect(t.currentCount).toBe(0);
  });

  it("infinito, mudança de delay e delay inválido", () => {
    const t = new Timer(100);
    t.start();
    vi.advanceTimersByTime(350);
    t.delay = 1000;
    vi.advanceTimersByTime(999);
    expect([t.currentCount, t.running]).toEqual([3, true]);
    t.stop();
    expect(() => new Timer(-1)).toThrow(RangeError);
  });
});

describe("utilitários e ui", () => {
  it("getTimer não diminui", () => {
    const a = getTimer();
    expect(getTimer()).toBeGreaterThanOrEqual(a);
  });

  it("Dictionary", () => {
    const d = new Dictionary();
    d["a"] = 1;
    d["delete"] = 2;
    expect([d["a"], d["delete"], "a" in d, Object.keys(d)]).toEqual([1, 2, true, ["a", "delete"]]);
    delete d["delete"];
    const key = {};
    d[__key(key)] = "obj";
    d[__key({})] = "outra";
    expect([d[__key(key)], __key(key) in d, __key({}) in d]).toEqual(["obj", true, false]);
  });

  it("Keyboard e Mouse sem DOM", () => {
    expect([Keyboard.SPACE, Keyboard.LEFT, Keyboard.A, Keyboard.F5]).toEqual([32, 37, 65, 116]);
    Mouse.hide();
    expect(Mouse._cssOverride).toBe("none");
    Mouse.show();
    Mouse.cursor = MouseCursor.BUTTON;
    expect(Mouse._cssOverride).toBe("pointer");
    Mouse.cursor = MouseCursor.AUTO;
    expect(Mouse._cssOverride).toBeNull();
  });
});
