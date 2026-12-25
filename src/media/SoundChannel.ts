import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { SoundMixer } from "./SoundMixer";
import { SoundTransform } from "./SoundTransform";

/** Criado por Sound.play(). Volume é aplicado; `pan` é guardado mas não tem efeito. */
export class SoundChannel extends EventDispatcher {
  private _audio: HTMLAudioElement | null;
  private _transform: SoundTransform;
  private _position: number;
  private _loops: number;
  private _start: number;

  constructor(audio: HTMLAudioElement | null = null, startTime = 0, loops = 0, transform: SoundTransform | null = null) {
    super();
    this._audio = audio;
    this._start = startTime;
    this._position = startTime;
    this._loops = loops;
    this._transform = new SoundTransform(transform?.volume ?? 1, transform?.pan ?? 0);
    SoundMixer._channels.add(this);
    if (audio) {
      this._applyVolume();
      audio.onended = () => this._ended();
      audio.currentTime = startTime / 1000;
      this._resume();
    }
  }

  get position(): number {
    return this._audio ? this._audio.currentTime * 1000 : this._position;
  }

  get leftPeak(): number {
    return 0;
  }

  get rightPeak(): number {
    return 0;
  }

  get soundTransform(): SoundTransform {
    return new SoundTransform(this._transform.volume, this._transform.pan);
  }

  set soundTransform(value: SoundTransform) {
    this._transform = new SoundTransform(value.volume, value.pan);
    this._applyVolume();
  }

  stop(): void {
    this._position = this.position;
    if (this._audio) {
      this._audio.onended = null;
      this._audio.pause();
      this._audio = null;
    }
    SoundMixer._channels.delete(this);
  }

  /** @internal */
  _applyVolume(): void {
    if (!this._audio) return;
    const volume = this._transform.volume * SoundMixer.soundTransform.volume;
    this._audio.volume = Math.max(0, Math.min(1, volume || 0));
  }

  /** @internal Fim de uma repetição. */
  _ended(): void {
    if (!SoundMixer._channels.has(this)) return;
    if (this._loops > 1) {
      this._loops--;
      if (this._audio) {
        this._audio.currentTime = this._start / 1000;
        this._resume();
      }
      return;
    }
    this.stop();
    this.dispatchEvent(new Event(Event.SOUND_COMPLETE));
  }

  private _resume(): void {
    // O navegador pode recusar antes de um gesto do usuário.
    this._audio?.play()?.catch(() => {});
  }
}
