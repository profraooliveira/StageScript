import { afterEach, describe, expect, it, vi } from "vitest";
import { Loader } from "../src/display/Loader";
import { Event } from "../src/events/Event";
import { IOErrorEvent } from "../src/events/IOErrorEvent";
import { Sound } from "../src/media/Sound";
import { SoundMixer } from "../src/media/SoundMixer";
import { SoundTransform } from "../src/media/SoundTransform";
import { SharedObject } from "../src/net/SharedObject";
import { URLLoader } from "../src/net/URLLoader";
import { URLRequest } from "../src/net/URLRequest";
import { URLVariables } from "../src/net/URLVariables";

afterEach(() => vi.unstubAllGlobals());

const next = (target: { addEventListener: (t: string, l: (e: Event) => void) => void }, type: string) =>
  new Promise<Event>((resolve) => target.addEventListener(type, resolve));

describe("SharedObject", () => {
  it("em memória: flush, mesma instância, clear", () => {
    const so = SharedObject.getLocal("save");
    so.data.score = 10;
    expect(so.flush()).toBe("flushed");
    expect(SharedObject.getLocal("save")).toBe(so);
    so.close();
    expect(SharedObject.getLocal("save").data.score).toBe(10);
    SharedObject.getLocal("save").clear();
    expect(SharedObject.getLocal("save").data).toEqual({});
  });

  it("usa localStorage quando há DOM", () => {
    const store = new Map<string, string>([["stagescript.so:/web", '{"a":1}']]);
    vi.stubGlobal("document", {});
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    const so = SharedObject.getLocal("web");
    expect(so.data.a).toBe(1);
    so.data.a = 2;
    so.flush();
    expect(store.get("stagescript.so:/web")).toBe('{"a":2}');
    so.clear();
    expect(store.size).toBe(0);
  });
});

describe("URLLoader", () => {
  it("COMPLETE com texto e variáveis", async () => {
    vi.stubGlobal("fetch", async () => new Response("a=1&b=x+y"));
    const loader = new URLLoader();
    loader.dataFormat = "variables";
    loader.load(new URLRequest("/x"));
    await next(loader, Event.COMPLETE);
    expect(loader.data).toBeInstanceOf(URLVariables);
    expect({ ...loader.data }).toEqual({ a: "1", b: "x y" });
  });

  it("IO_ERROR em HTTP 404", async () => {
    vi.stubGlobal("fetch", async () => new Response("não", { status: 404 }));
    const loader = new URLLoader(new URLRequest("/x"));
    await next(loader, IOErrorEvent.IO_ERROR);
    expect(loader.data).toBe("não");
  });
});

describe("mídia sem DOM", () => {
  it("Sound e SoundChannel são seguros", async () => {
    const sound = new Sound(new URLRequest("a.mp3"));
    await next(sound, IOErrorEvent.IO_ERROR);
    const channel = sound.play(500, 2, new SoundTransform(0.5));
    expect([channel.position, sound.length]).toEqual([500, 0]);
    const done = vi.fn();
    channel.addEventListener(Event.SOUND_COMPLETE, done);
    channel._ended();
    expect(done).not.toHaveBeenCalled();
    channel._ended();
    expect(done).toHaveBeenCalledTimes(1);
    const other = sound.play();
    SoundMixer.stopAll();
    expect(SoundMixer._channels.size).toBe(0);
    other._ended();
  });

  it("Loader sem Image despacha IO_ERROR", async () => {
    const loader = new Loader();
    loader.load(new URLRequest("a.png"));
    await next(loader.contentLoaderInfo, IOErrorEvent.IO_ERROR);
    expect(loader.content).toBeNull();
  });
});
