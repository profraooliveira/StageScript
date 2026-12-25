import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { IOErrorEvent } from "../events/IOErrorEvent";
import { ProgressEvent } from "../events/ProgressEvent";
import type { URLRequest } from "../net/URLRequest";
import { SoundChannel } from "./SoundChannel";
import type { SoundTransform } from "./SoundTransform";

/** Sobre HTMLAudioElement; sem DOM, carrega com IO_ERROR e toca em canais inertes. */
export class Sound extends EventDispatcher {
  private _audio: HTMLAudioElement | null = null;
  private _url: string | null = null;
  private _bytesLoaded = 0;
  private _bytesTotal = 0;

  constructor(stream: URLRequest | null = null) {
    super();
    if (stream) this.load(stream);
  }

  get url(): string | null {
    return this._url;
  }

  /** Duração em milissegundos (0 enquanto desconhecida). */
  get length(): number {
    const duration = this._audio?.duration ?? 0;
    return Number.isFinite(duration) ? duration * 1000 : 0;
  }

  get bytesLoaded(): number {
    return this._bytesLoaded;
  }

  get bytesTotal(): number {
    return this._bytesTotal;
  }

  load(stream: URLRequest): void {
    if (this._url !== null) throw new Error("Error #2037: Sound.load() só pode ser chamado uma vez.");
    this._url = stream.url;
    const fail = () =>
      this.dispatchEvent(
        new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2032: erro de stream: ${stream.url}`),
      );
    if (typeof Audio === "undefined") {
      queueMicrotask(fail);
      return;
    }
    const audio = new Audio();
    this._audio = audio;
    audio.preload = "auto";
    audio.addEventListener("error", fail);
    audio.addEventListener(
      "canplaythrough",
      () => {
        // <audio> não informa bytes; usamos a duração em ms.
        this._bytesLoaded = this._bytesTotal = Math.round(this.length);
        this.dispatchEvent(
          new ProgressEvent(ProgressEvent.PROGRESS, false, false, this._bytesLoaded, this._bytesTotal),
        );
        this.dispatchEvent(new Event(Event.COMPLETE));
      },
      { once: true },
    );
    audio.src = stream.url;
    audio.load();
  }

  play(startTime = 0, loops = 0, sndTransform: SoundTransform | null = null): SoundChannel {
    // Cada play usa um elemento próprio para permitir sons sobrepostos.
    const audio = this._audio ? (this._audio.cloneNode(true) as HTMLAudioElement) : null;
    return new SoundChannel(audio, startTime, loops, sndTransform);
  }

  close(): void {
    if (this._audio) this._audio.src = "";
    this._audio = null;
  }
}
