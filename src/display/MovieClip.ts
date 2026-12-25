import { Event } from "../events/Event";
import { IOErrorEvent } from "../events/IOErrorEvent";
import { Rectangle } from "../geom/Rectangle";
import type { SoundTransform } from "../media/SoundTransform";
import { Bitmap } from "./Bitmap";
import { BitmapData } from "./BitmapData";
import type { DisplayObject } from "./DisplayObject";
import type { FrameLabel } from "./FrameLabel";
import type { Graphics } from "./Graphics";
import { Library } from "./Library";
import type { Scene } from "./Scene";
import { Shape } from "./Shape";
import { Sprite } from "./Sprite";
import type { FrameSource } from "./timeline/FrameSource";
import { GifSource, type GifSourceOptions } from "./timeline/GifSource";
import type { ITimeline, LabelPosition } from "./timeline/ITimeline";
import { LottieSource, type LottieSourceOptions } from "./timeline/LottieSource";
import { Timeline } from "./timeline/Timeline";
import { VideoSource, type VideoSourceOptions } from "./timeline/VideoSource";

/** Filho declarado num quadro: instanciado a partir de um símbolo da biblioteca. */
export interface FrameChildSpec {
  symbol: string;
  /** Nome da instância; quadros que repetem o nome reaproveitam o mesmo objeto. */
  name?: string;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  alpha?: number;
}

export type FrameChild = DisplayObject | (() => DisplayObject) | FrameChildSpec;

export interface BitmapRegion {
  bitmapData: BitmapData;
  rect: Rectangle;
}

export type FrameDef = ((g: Graphics) => void) | BitmapData | BitmapRegion | FrameChild[] | null;

export interface TimelineDef {
  frames: FrameDef[];
  /** rótulo → número do quadro (base 1) ou `{ time }` em segundos */
  labels?: Record<string, LabelPosition>;
  scenes?: { name: string; numFrames: number }[];
  frameRate?: number;
  loop?: boolean;
  /** Mídia usada no lugar de `frames` (uma só destas). */
  video?: string;
  gif?: string;
  lottie?: string | object;
  /** Fábrica: cada instância precisa da própria fonte. */
  source?: () => FrameSource;
  muted?: boolean;
}

export type VideoClipOptions = VideoSourceOptions;
export type GifClipOptions = GifSourceOptions & { loop?: boolean; frameRate?: number };
export type LottieClipOptions = LottieSourceOptions & { loop?: boolean; frameRate?: number };

function sourceFor(def: TimelineDef): FrameSource | null {
  if (def.source) return def.source();
  if (def.video !== undefined) return new VideoSource(def.video, { frameRate: def.frameRate, muted: def.muted, loop: def.loop });
  if (def.gif !== undefined) return new GifSource(def.gif);
  if (def.lottie !== undefined) return new LottieSource(def.lottie);
  return null;
}

export class MovieClip extends Sprite implements ITimeline {
  /** Como no AS3 (usado por SimpleButton/MovieClip em modo botão). */
  enabled = true;
  trackAsMenu = false;

  private _frames: FrameDef[] = [null];
  private _frameShape: Shape | null = null;
  private _frameBitmap: Bitmap | null = null;
  private _managed: DisplayObject[] = [];
  private _instances = new Map<unknown, DisplayObject>();
  /** @internal */
  readonly _timeline: Timeline = new Timeline({
    owner: this,
    apply: (index) => {
      if (!this._timeline.source) this._applyFrame(index);
    },
    stageRate: () => this._stage?.frameRate,
    loaded: (error) => {
      if (!error) this.dispatchEvent(new Event(Event.COMPLETE));
      else this.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, error.message));
    },
  });

  constructor(source?: FrameSource) {
    super();
    if (source) this.setSource(source);
  }

  /** Clipe a partir de um vídeo (com áudio). O seek por quadro é aproximado. */
  static fromVideo<T extends MovieClip = MovieClip>(this: new () => T, url: string, options: VideoClipOptions = {}): T {
    const clip = new this();
    if (options.loop !== undefined) clip.loop = options.loop;
    clip.setSource(new VideoSource(url, options));
    return clip;
  }

  /** Clipe a partir de um GIF/APNG/WebP animado, com as durações de cada quadro. */
  static fromGif<T extends MovieClip = MovieClip>(this: new () => T, url: string | Uint8Array, options: GifClipOptions = {}): T {
    const clip = new this();
    if (options.loop !== undefined) clip.loop = options.loop;
    clip.setSource(new GifSource(url, options), { frameRate: options.frameRate });
    return clip;
  }

  /** Clipe a partir de um Lottie (URL, texto ou objeto JSON); requer `lottie-web`. */
  static fromLottie<T extends MovieClip = MovieClip>(this: new () => T, data: string | object, options: LottieClipOptions = {}): T {
    const clip = new this();
    if (options.loop !== undefined) clip.loop = options.loop;
    clip.setSource(new LottieSource(data, options), { frameRate: options.frameRate });
    return clip;
  }

  /** Troca a linha do tempo por uma fonte; despacha `Event.COMPLETE` ou `IOErrorEvent.IO_ERROR`. */
  setSource(source: FrameSource, options: { labels?: Record<string, LabelPosition>; frameRate?: number } = {}): void {
    this._frames = [null];
    this._applyFrame(0);
    this._timeline.setSource(source, options);
  }

  /** @internal Instala a linha do tempo (usado por Library.attach). */
  _setTimeline(def: TimelineDef): void {
    this._instances.clear();
    if (def.loop !== undefined) this.loop = def.loop;
    const source = sourceFor(def);
    if (source) {
      // no vídeo, `frameRate` numera os quadros da fonte; não muda a velocidade
      this.setSource(source, { labels: def.labels, frameRate: def.video === undefined ? def.frameRate : undefined });
      return;
    }
    this._frames = def.frames.length > 0 ? def.frames.slice() : [null];
    this._timeline.reset({ count: this._frames.length, labels: def.labels, scenes: def.scenes, frameRate: def.frameRate });
  }

  get currentFrame(): number { return this._timeline.currentFrame; }
  get totalFrames(): number { return this._timeline.count; }
  get framesLoaded(): number { return this._timeline.framesLoaded; }
  get isPlaying(): boolean { return this._timeline.playing; }
  get currentLabel(): string | null { return this._timeline.currentLabel; }
  get currentFrameLabel(): string | null { return this._timeline.currentFrameLabel; }
  get currentLabels(): FrameLabel[] { return this._timeline.currentLabels; }
  get currentScene(): Scene { return this._timeline.currentScene; }
  get scenes(): Scene[] { return this._timeline.scenes; }

  /** segundos */
  get currentTime(): number { return this._timeline.currentTime; }
  set currentTime(value: number) { this._timeline.seekTime(value); }
  get duration(): number { return this._timeline.duration; }
  /** Padrão: o da fonte ou o do stage. */
  get frameRate(): number { return this._timeline.frameRate; }
  set frameRate(value: number) { this._timeline.frameRate = value; }
  get loop(): boolean { return this._timeline.loop; }
  set loop(value: boolean) { this._timeline.setLoop(value); }
  get playbackRate(): number { return this._timeline.playbackRate; }
  set playbackRate(value: number) { this._timeline.playbackRate = value; }

  /** Volume do áudio da fonte (o `pan` não se aplica ao `<video>`). */
  get soundTransform(): SoundTransform { return { volume: this._timeline.volume, pan: 0 } as SoundTransform; }
  set soundTransform(value: SoundTransform) { this._timeline.volume = value.volume; }

  play(): void { this._timeline.play(); }
  stop(): void { this._timeline.stop(); }
  gotoAndPlay(frame: number | string, scene?: string | null): void { this._timeline.goto(frame, true, scene); }
  gotoAndStop(frame: number | string, scene?: string | null): void { this._timeline.goto(frame, false, scene); }
  gotoTimeAndPlay(seconds: number): void { this._timeline.gotoTime(seconds, true); }
  gotoTimeAndStop(seconds: number): void { this._timeline.gotoTime(seconds, false); }
  nextFrame(): void { this._timeline.nextFrame(); }
  prevFrame(): void { this._timeline.prevFrame(); }
  nextScene(): void { this._timeline.nextScene(); }
  prevScene(): void { this._timeline.prevScene(); }
  addLabel(name: string, position: LabelPosition): void { this._timeline.addLabel(name, position); }

  /** addFrameScript(índiceBase0, função, índice, função, ...); função null remove. */
  addFrameScript(...args: (number | (() => void) | null)[]): void {
    this._timeline.addFrameScript(args);
  }

  override _advanceFrame(): void {
    super._advanceFrame();
    this._timeline.advance();
  }

  /** @internal Fora do palco não há quem acompanhe a mídia: pausa (retoma ao voltar). */
  override _setStage(stage: Parameters<Sprite["_setStage"]>[0]): void {
    super._setStage(stage);
    if (!stage) this._timeline.source?.native?.pause();
  }

  private _sourceRect(): Rectangle | null {
    const source = this._timeline.loading ? null : this._timeline.source;
    return source ? new Rectangle(0, 0, source.width, source.height) : null;
  }

  override _renderSelf(ctx: CanvasRenderingContext2D): void {
    super._renderSelf(ctx);
    if (!this._timeline.loading) this._timeline.source?.draw(ctx, this._timeline.index + 1);
  }

  override _getSelfBounds(): Rectangle {
    const media = this._sourceRect();
    return media ? media.union(super._getSelfBounds()) : super._getSelfBounds();
  }

  override _getSelfRect(): Rectangle {
    const media = this._sourceRect();
    return media ? media.union(super._getSelfRect()) : super._getSelfRect();
  }

  override _hitTestSelf(localX: number, localY: number): boolean {
    return super._hitTestSelf(localX, localY) || !!this._sourceRect()?.contains(localX, localY);
  }

  override _tracePath(ctx: CanvasRenderingContext2D): void {
    super._tracePath(ctx);
    const media = this._sourceRect();
    if (media) ctx.rect(media.x, media.y, media.width, media.height);
  }

  private _applyFrame(index: number): void {
    const def = this._frames[index] ?? null;
    const next: DisplayObject[] = [];
    if (typeof def === "function") {
      const shape = (this._frameShape ??= new Shape());
      shape.graphics.clear();
      def(shape.graphics);
      next.push(shape);
    } else if (def instanceof BitmapData) {
      next.push(this._bitmapFor(def, null));
    } else if (Array.isArray(def)) {
      for (const child of def) next.push(this._instantiate(child));
    } else if (def) {
      next.push(this._bitmapFor(def.bitmapData, def.rect));
    }

    for (const old of this._managed) {
      if (!next.includes(old) && old.parent === this) this.removeChild(old);
    }
    this._managed = next;
    next.forEach((child, i) => {
      const index = Math.min(i, this.numChildren);
      if (child.parent === this) this.setChildIndex(child, Math.min(i, this.numChildren - 1));
      else this.addChildAt(child, index);
    });
  }

  private _bitmapFor(data: BitmapData, rect: Rectangle | null): Bitmap {
    const bitmap = (this._frameBitmap ??= new Bitmap());
    bitmap.bitmapData = data;
    bitmap._sourceRect = rect;
    return bitmap;
  }

  private _instantiate(child: FrameChild): DisplayObject {
    if (typeof child === "function") {
      let instance = this._instances.get(child);
      if (!instance) this._instances.set(child, (instance = child()));
      return instance;
    }
    if (!("symbol" in child)) return child as DisplayObject;
    const spec = child as FrameChildSpec;
    const key = spec.name ? `${spec.symbol}:${spec.name}` : spec;
    let instance = this._instances.get(key);
    if (!instance) {
      instance = Library.create(spec.symbol) as unknown as DisplayObject;
      this._instances.set(key, instance);
      if (this._timeline.advancing && instance instanceof MovieClip) instance._timeline.holdFrame = true;
      if (spec.name) {
        instance.name = spec.name;
        // Nome de instância vira propriedade do clipe, sem sobrescrever a API.
        const self = this as unknown as Record<string, unknown>;
        if (!(spec.name in this) || self[spec.name] == null) self[spec.name] = instance;
      }
    }
    for (const prop of ["x", "y", "scaleX", "scaleY", "rotation", "alpha"] as const) {
      const value = spec[prop];
      if (value !== undefined) instance[prop] = value;
    }
    return instance;
  }
}
