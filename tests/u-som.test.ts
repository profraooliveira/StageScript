import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Event } from "../src/events/Event";
import { IOErrorEvent } from "../src/events/IOErrorEvent";
import { ProgressEvent } from "../src/events/ProgressEvent";
import { Sound } from "../src/media/Sound";
import { SoundMixer } from "../src/media/SoundMixer";
import { SoundTransform } from "../src/media/SoundTransform";
import { URLRequest } from "../src/net/URLRequest";

/** Só o contrato de HTMLAudioElement que o runtime usa: não há áudio real no Node. */
class AudioFalso {
  static criados: AudioFalso[] = [];
  duration = NaN;
  currentTime = 0;
  volume = 1;
  src = "";
  preload = "";
  paused = true;
  onended: (() => void) | null = null;
  private ouvintes: Record<string, Array<() => void>> = {};
  constructor() {
    AudioFalso.criados.push(this);
  }
  addEventListener(tipo: string, fn: () => void) {
    (this.ouvintes[tipo] ??= []).push(fn);
  }
  emite(tipo: string) {
    for (const fn of this.ouvintes[tipo] ?? []) fn();
  }
  load() {}
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  cloneNode() {
    const copia = new AudioFalso();
    copia.src = this.src;
    return copia;
  }
}

const ultimo = () => AudioFalso.criados.at(-1)!;

beforeEach(() => {
  AudioFalso.criados = [];
  vi.stubGlobal("Audio", AudioFalso);
});
afterEach(() => {
  SoundMixer.stopAll();
  SoundMixer.soundTransform = new SoundTransform();
  vi.unstubAllGlobals();
});

describe("Sound: carregamento", () => {
  it("canplaythrough dispara PROGRESS e COMPLETE com a duração em ms", () => {
    const som = new Sound();
    const vistos: unknown[] = [];
    som.addEventListener(ProgressEvent.PROGRESS, (e: any) => vistos.push([e.type, e.bytesLoaded, e.bytesTotal]));
    som.addEventListener(Event.COMPLETE, (e) => vistos.push(e.type));
    som.load(new URLRequest("musica.mp3"));
    expect([som.url, som.length, ultimo().src]).toEqual(["musica.mp3", 0, "musica.mp3"]);
    ultimo().duration = 1.5;
    ultimo().emite("canplaythrough");
    expect(vistos).toEqual([["progress", 1500, 1500], "complete"]);
    expect([som.length, som.bytesLoaded, som.bytesTotal]).toEqual([1500, 1500, 1500]);
  });

  it("erro do elemento vira IO_ERROR com o código #2032", () => {
    const som = new Sound(new URLRequest("falta.mp3"));
    let texto = "";
    som.addEventListener(IOErrorEvent.IO_ERROR, (e: any) => (texto = e.text));
    ultimo().emite("error");
    expect(texto).toContain("Error #2032");
    expect(texto).toContain("falta.mp3");
  });

  it("load só pode ser chamado uma vez", () => {
    const som = new Sound(new URLRequest("a.mp3"));
    expect(() => som.load(new URLRequest("b.mp3"))).toThrow("Error #2037");
    expect(som.url).toBe("a.mp3");
  });

  it("close solta o elemento e zera a fonte", () => {
    const som = new Sound(new URLRequest("a.mp3"));
    const audio = ultimo();
    som.close();
    expect(audio.src).toBe("");
    expect(som.length).toBe(0);
  });
});

describe("SoundChannel e SoundMixer", () => {
  const tocar = (inicio = 0, repeticoes = 0, t: SoundTransform | null = null) => {
    const canal = new Sound(new URLRequest("a.mp3")).play(inicio, repeticoes, t);
    return { canal, audio: ultimo() };
  };

  it("cada play usa um elemento próprio, a partir do instante pedido", () => {
    const som = new Sound(new URLRequest("a.mp3"));
    som.play(2000);
    const primeiro = ultimo();
    som.play();
    expect(ultimo()).not.toBe(primeiro);
    expect([primeiro.currentTime, primeiro.paused, ultimo().paused]).toEqual([2, false, false]);
  });

  it("o volume do canal é multiplicado pelo do mixer e limitado a 0..1", () => {
    const { canal, audio } = tocar(0, 0, new SoundTransform(0.5));
    expect(audio.volume).toBe(0.5);
    SoundMixer.soundTransform = new SoundTransform(0.5);
    expect(audio.volume).toBe(0.25);
    canal.soundTransform = new SoundTransform(10, -1);
    expect(audio.volume).toBe(1);
    expect([canal.soundTransform.volume, canal.soundTransform.pan]).toEqual([10, -1]);
    canal.soundTransform = new SoundTransform(-3);
    expect(audio.volume).toBe(0);
  });

  it("os getters de soundTransform devolvem cópias", () => {
    const { canal } = tocar();
    canal.soundTransform.volume = 0;
    SoundMixer.soundTransform.volume = 0;
    expect([canal.soundTransform.volume, SoundMixer.soundTransform.volume]).toEqual([1, 1]);
  });

  it("com loops repete do início pedido e só dispara SOUND_COMPLETE na última", () => {
    const { canal, audio } = tocar(500, 2);
    let fins = 0;
    canal.addEventListener(Event.SOUND_COMPLETE, () => fins++);
    audio.currentTime = 9;
    audio.onended!();
    expect([fins, audio.currentTime]).toEqual([0, 0.5]);
    const fim = audio.onended!;
    fim();
    expect(fins).toBe(1);
    fim();
    expect(fins).toBe(1);
  });

  it("stop pausa, guarda a posição e não dispara SOUND_COMPLETE", () => {
    const { canal, audio } = tocar();
    let fins = 0;
    canal.addEventListener(Event.SOUND_COMPLETE, () => fins++);
    audio.currentTime = 3;
    canal.stop();
    audio.currentTime = 8;
    expect([canal.position, audio.paused, audio.onended, fins]).toEqual([3000, true, null, 0]);
    expect([canal.leftPeak, canal.rightPeak]).toEqual([0, 0]);
  });

  it("stopAll para todos os canais", () => {
    const a = tocar().audio;
    const b = tocar().audio;
    SoundMixer.stopAll();
    expect([a.paused, b.paused, SoundMixer._channels.size]).toEqual([true, true, 0]);
  });

  it("sem Audio, carregar dispara IO_ERROR e tocar devolve um canal inerte", async () => {
    vi.stubGlobal("Audio", undefined);
    const som = new Sound(new URLRequest("a.mp3"));
    const erro = await new Promise<Event>((resolve) => som.addEventListener(IOErrorEvent.IO_ERROR, resolve));
    expect(erro.type).toBe(IOErrorEvent.IO_ERROR);
    const canal = som.play(1200);
    expect(canal.position).toBe(1200);
    canal.stop();
    expect(canal.position).toBe(1200);
  });
});
