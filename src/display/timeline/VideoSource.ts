import type { FrameSource, NativePlayback } from "./FrameSource";

export interface VideoSourceOptions {
  /** Quadros por segundo usados para numerar os quadros (o vídeo não informa). Padrão: 30. */
  frameRate?: number;
  muted?: boolean;
  loop?: boolean;
}

/**
 * `<video>` fora da tela como fonte de quadros. O seek por quadro é APROXIMADO: o navegador busca
 * pelo tempo `(n-1)/frameRate`, e vídeos de quadro variável ou fps diferente podem mostrar o vizinho.
 */
export class VideoSource implements FrameSource, NativePlayback {
  readonly ready: Promise<void>;
  readonly frameRate: number;
  private readonly _video: HTMLVideoElement | null;
  private _frames = 1;
  private _mediaTime: number | null = null;
  private _mediaStamp = 0;
  private _wantsPlay = false;
  private _muted: boolean;

  constructor(video: string | HTMLVideoElement, options: VideoSourceOptions = {}) {
    this.frameRate = options.frameRate ?? 30;
    if (!(this.frameRate > 0)) throw new RangeError("frameRate deve ser maior que zero.");
    if (typeof video !== "string") this._video = video;
    else if (typeof document !== "undefined") {
      const element = document.createElement("video");
      element.crossOrigin = "anonymous"; // sem isso o canvas fica "tainted"
      element.playsInline = true;
      element.preload = "auto";
      element.src = video;
      this._video = element;
    } else this._video = null;
    this._muted = options.muted ?? this._video?.muted ?? false;
    if (this._video) {
      this._video.muted = this._muted;
      this._video.loop = options.loop ?? true;
    }
    this.ready = this._load(typeof video === "string" ? video : "<video>");
    this.ready.catch(() => {});
  }

  private _load(name: string): Promise<void> {
    const video = this._video;
    if (!video) return Promise.reject(new Error(`Não há documento para carregar o vídeo: ${name}`));
    return new Promise((resolve, reject) => {
      let unbounded = false;
      const events = ["loadeddata", "durationchange", "seeked", "error"];
      const finish = (error?: Error): void => {
        events.forEach((type) => video.removeEventListener(type, check));
        if (error) return reject(error);
        this._frames = Math.max(1, Math.round(video.duration * this.frameRate));
        this._watchFrames();
        resolve();
      };
      const check = (event?: { type: string }): void => {
        if (event?.type === "error" || video.error) return finish(new Error(`Não foi possível carregar o vídeo: ${name}`));
        if (video.readyState < 2) return;
        // webm gravado por MediaRecorder não tem duração: buscar o fim obriga o navegador a calculá-la
        if (video.duration === Infinity) {
          if (!unbounded) {
            unbounded = true;
            video.currentTime = 1e101;
          }
          return;
        }
        if (unbounded) video.currentTime = 0;
        finish();
      };
      events.forEach((type) => video.addEventListener(type, check));
      check();
    });
  }

  private _watchFrames(): void {
    const video = this._video as any;
    if (!video.requestVideoFrameCallback) return;
    const onFrame = (_now: number, meta: { mediaTime: number }): void => {
      this._mediaTime = meta.mediaTime;
      this._mediaStamp = Date.now();
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  }

  get element(): HTMLVideoElement | null { return this._video; }
  get totalFrames(): number { return this._frames; }
  get width(): number { return this._video?.videoWidth ?? 0; }
  get height(): number { return this._video?.videoHeight ?? 0; }
  get native(): NativePlayback { return this; }

  draw(ctx: CanvasRenderingContext2D): void {
    if (this._video && this._video.readyState >= 2) ctx.drawImage(this._video, 0, 0, this.width, this.height);
  }

  // ---- reprodução nativa

  play(): void {
    const video = this._video;
    if (!video || !video.paused || this._wantsPlay) return;
    this._wantsPlay = true;
    video.muted = this._muted;
    Promise.resolve(video.play())
      .catch((error: { name?: string }) => {
        // política de autoplay: sem gesto do usuário só toca mudo
        if (error?.name !== "NotAllowedError" || !this._wantsPlay) return;
        video.muted = true;
        return video.play();
      })
      .catch(() => {})
      .finally(() => (this._wantsPlay = false));
  }

  pause(): void {
    this._wantsPlay = false;
    this._mediaTime = null;
    if (this._video && !this._video.paused) this._video.pause();
  }

  seek(seconds: number): void {
    this._mediaTime = null;
    if (this._video) this._video.currentTime = seconds;
  }

  get currentTime(): number {
    // o quadro realmente apresentado (rVFC); fora da tela o callback pode não vir
    if (this._mediaTime !== null && !this._video!.paused && Date.now() - this._mediaStamp < 250) return this._mediaTime;
    return this._video?.currentTime ?? 0;
  }

  get ended(): boolean { return this._video?.ended ?? false; }
  get loop(): boolean { return this._video?.loop ?? false; }
  set loop(value: boolean) { if (this._video) this._video.loop = value; }
  get playbackRate(): number { return this._video?.playbackRate ?? 1; }
  set playbackRate(value: number) {
    // faixa aceita pelos navegadores; 0 é tratado pela linha do tempo (pausa)
    if (this._video && value > 0) this._video.playbackRate = Math.min(16, Math.max(0.0625, value));
  }
  get volume(): number { return this._video?.volume ?? 1; }
  set volume(value: number) { if (this._video) this._video.volume = value; }

  dispose(): void {
    this.pause();
  }
}
