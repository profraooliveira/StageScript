import { HtmlObject } from "./HtmlObject";

/** Base de `HtmlVideo`/`HtmlAudio`. Tempos em milissegundos, como em `Sound`/`SoundChannel`. */
export class HtmlMedia extends HtmlObject {
  /** @internal */
  get _media(): HTMLMediaElement { return this.element as HTMLMediaElement; }
  get source(): string { return this._media.getAttribute("src") ?? ""; }
  set source(value: string) { this._media.setAttribute("src", value); }
  get position(): number { return this._media.currentTime * 1000; }
  set position(value: number) { this._media.currentTime = value / 1000; }
  get length(): number { return (this._media.duration || 0) * 1000; }
  get volume(): number { return this._media.volume; }
  set volume(value: number) { this._media.volume = Math.min(1, Math.max(0, value)); }
  get muted(): boolean { return this._media.muted; }
  set muted(value: boolean) { this._media.muted = value; }
  get loop(): boolean { return this._media.loop; }
  set loop(value: boolean) { this._media.loop = value; }
  get isPlaying(): boolean { return !this._media.paused && !this._media.ended; }

  play(): Promise<void> { return Promise.resolve(this._media.play()); }
  pause(): void { this._media.pause(); }
  stop(): void {
    this._media.pause();
    this._media.currentTime = 0;
  }
}
