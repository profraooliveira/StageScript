/** Apoio aos testes do compilador: libs do TS, stub do runtime e runtime falso. */
// @ts-ignore -- o projeto não instala @types/node
import { readdirSync, readFileSync } from "node:fs";
// @ts-ignore -- o projeto não instala @types/node
import { createRequire } from "node:module";
// @ts-ignore -- o projeto não instala @types/node
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { compileProject, type CompileOptions } from "../src/compiler";
import * as helpers from "../src/compiler/helpers";

const libDir = dirname(createRequire(import.meta.url).resolve("typescript"));
export const typeFiles: Record<string, string> = {};
for (const name of readdirSync(libDir)) {
  if (/^lib\..*d\.ts$/.test(name)) typeFiles[name] = readFileSync(join(libDir, name), "utf8");
}
typeFiles["stagescript.d.ts"] = `
declare module "stagescript" {
  export class Event { static readonly ENTER_FRAME: string; readonly type: string; readonly target: any; constructor(type: string, bubbles?: boolean); }
  export class EventDispatcher {
    addEventListener(type: string, listener: (event: any) => void): void;
    removeEventListener(type: string, listener: (event: any) => void): void;
    dispatchEvent(event: Event): boolean;
  }
  export class Graphics { beginFill(color: number): void; drawCircle(x: number, y: number, r: number): void; endFill(): void; }
  export class DisplayObject extends EventDispatcher { x: number; y: number; name: string; get parent(): DisplayObject; }
  export class Sprite extends DisplayObject { readonly graphics: Graphics; addChild(child: DisplayObject): DisplayObject; }
  export class MovieClip extends Sprite { stop(): void; play(): void; readonly currentFrame: number; }
  export class HtmlSprite extends EventDispatcher { className: string; addClass(name: string): void; }
  export function getTimer(): number;
}
`;

export function fakeRuntime() {
  const log: string[] = [];
  class Event {
    static ENTER_FRAME = "enterFrame";
    target: unknown = null;
    constructor(readonly type: string) {}
  }
  class EventDispatcher {
    listeners: Record<string, Function[]> = {};
    addEventListener(type: string, fn: Function) {
      (this.listeners[type] ??= []).push(fn);
    }
    removeEventListener(type: string, fn: Function) {
      this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
    }
    dispatchEvent(event: Event) {
      event.target = this;
      for (const fn of [...(this.listeners[event.type] ?? [])]) fn.call(undefined, event);
      return true;
    }
  }
  class DisplayObject extends EventDispatcher {
    x = 0;
    y = 0;
    name = "instance";
    parent: unknown = null;
  }
  class Sprite extends DisplayObject {
    graphics = { beginFill() {}, drawCircle() {}, endFill() {} };
    children: DisplayObject[] = [];
    addChild(c: DisplayObject) {
      this.children.push(c);
      c.parent = this;
      return c;
    }
  }
  class MovieClip extends Sprite {
    playing = true;
    currentFrame = 1;
    stop() {
      this.playing = false;
    }
    play() {
      this.playing = true;
    }
  }
  class HtmlSprite extends EventDispatcher {
    className = "";
    addClass(name: string) {
      this.className = name;
    }
  }
  const runtime = {
    ...helpers,
    trace: (...args: unknown[]) => log.push(args.map(String).join(" ")),
    getTimer: () => 42,
    Event,
    EventDispatcher,
    DisplayObject,
    Sprite,
    MovieClip,
    HtmlSprite,
  };
  return { runtime, log };
}

export function compile(
  sources: Record<string, string>,
  entry = "Main.sts",
  format: "esm" | "iife" = "iife",
  extra: Partial<CompileOptions> = {},
) {
  return compileProject({ entry, readFile: (p) => sources[p], typeFiles, format, ...extra });
}

export function run(sources: Record<string, string>, entry = "Main.sts") {
  const result = compile(sources, entry);
  expect(result.diagnostics).toEqual([]);
  const { runtime, log } = fakeRuntime();
  const Main = new Function("StageScript", `return ${result.code}`)(runtime);
  const main = new Main();
  return { main, log, runtime, result, Main };
}

/** Classe Main com o corpo dado. */
export function main(body: string, extra = "", header = "extends Sprite") {
  return `package {
  import stagescript.display.Sprite;
  import stagescript.display.MovieClip;
  import stagescript.events.Event;
  public class Main ${header} {
${body}
  }
}
${extra}`;
}
