import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { IOErrorEvent } from "../events/IOErrorEvent";
import type { FrameLabel } from "../display/FrameLabel";
import type { FrameSource } from "../display/timeline/FrameSource";
import { GifSource } from "../display/timeline/GifSource";
import type { ITimeline, LabelPosition } from "../display/timeline/ITimeline";
import { LottieSource } from "../display/timeline/LottieSource";
import { Timeline } from "../display/timeline/Timeline";
import { VideoSource } from "../display/timeline/VideoSource";
import { frameState, watchFrames } from "./frameLoop";
import { HtmlSprite } from "./HtmlSprite";
import { defaultTags } from "./registry";

interface FrameElement {
  element: HTMLElement;
  /** primeiro quadro (base 0) e quantos ocupa */
  start: number;
  length: number;
}

/**
 * `<sts-movieclip>`: a linha do tempo do MovieClip escrita no HTML.
 *
 * - filhos `<sts-frame label duration>`: só o quadro atual fica visível;
 * - `src` (vídeo, GIF/APNG/WebP ou Lottie `.json`): mídia criada dentro do elemento;
 * - sem os dois: controla as animações CSS/Web Animations do elemento e descendentes.
 *
 * Atributos: `frame-rate`, `autoplay` e `loop` (ligados por padrão, como no Flash; `="false"`
 * desliga), `muted`, `type` (`video`|`gif`|`lottie`) e `renderer` (Lottie). Depois de mudar o
 * conteúdo, chame `refresh()`.
 */
export class HtmlMovieClip extends HtmlSprite implements ITimeline {
  /** @internal */ _timeline: Timeline = new Timeline({
    owner: this,
    apply: () => this._show(),
    stageRate: () => frameState.frameRate,
    loaded: (error) => this._loaded(error),
  });
  /** @internal */ _frameElements: FrameElement[] = [];
  /** @internal */ _animations: Animation[] = [];
  /** @internal */ _added: Element | null = null;
  /** @internal */ _canvas: HTMLCanvasElement | null = null;
  /** @internal */ _ticker: EventDispatcher | null = null;
  /** @internal */ _incomplete = false;

  constructor(element?: Element | null) {
    super(element);
    const style = this.element.style;
    if (!style.display) style.display = "inline-block"; // elementos próprios são inline
    this.refresh();
  }

  private _flag(name: string): boolean {
    return this.element.getAttribute(name) !== "false";
  }

  /** (Re)lê os atributos e filhos, voltando ao quadro 1. */
  refresh(): void {
    this._timeline.dispose();
    this._added?.remove();
    this._added = this._canvas = null;
    this._animations = [];
    this._frameElements = [];
    this._incomplete = false;
    const rate = Number(this.element.getAttribute("frame-rate")) || undefined;
    this._timeline.loop = this._flag("loop");
    const src = this.element.getAttribute("src");
    let count = 0;
    for (const child of Array.from(this.element.children) as HTMLElement[]) {
      if (child.localName !== "sts-frame") continue;
      const length = Math.max(1, Math.trunc(Number(child.getAttribute("duration"))) || 1);
      this._frameElements.push({ element: child, start: count, length });
      count += length;
    }
    if (src) this._loadMedia(src, rate);
    else if (count) {
      const labels: Record<string, number> = {};
      for (const frame of this._frameElements) {
        const label = frame.element.getAttribute("label");
        if (label) labels[label] = frame.start + 1;
      }
      this._timeline.reset({ count, labels, frameRate: rate });
    } else this._loadAnimations(rate);
    if (!this._flag("autoplay")) this._timeline.stop();
  }

  private _loadAnimations(rate?: number): void {
    const element = this.element as any;
    this._animations = typeof element.getAnimations === "function" ? element.getAnimations({ subtree: true }) : [];
    let longest = 0;
    for (const animation of this._animations) {
      const timing = animation.effect?.getComputedTiming();
      if (!timing) continue;
      // animação infinita conta uma iteração
      const end = Number(timing.endTime);
      const length = Number.isFinite(end) ? end : Number(timing.delay ?? 0) + Number(timing.duration);
      if (Number.isFinite(length)) longest = Math.max(longest, length / 1000);
      animation.pause();
    }
    // criado solto ou antes dos estilos: tenta de novo ao entrar na página
    this._incomplete = !longest;
    this._timeline.reset({ count: 1, seconds: longest || null, frameRate: rate });
  }

  private _loadMedia(src: string, rate?: number): void {
    const doc = this.element.ownerDocument;
    const path = src.split(/[?#]/)[0]!.toLowerCase();
    const type = this.element.getAttribute("type")
      ?? (/\.json$/.test(path) ? "lottie" : /\.(gif|apng|png|webp)$/.test(path) ? "gif" : "video");
    let source: FrameSource;
    if (type === "lottie") {
      const renderer = (this.element.getAttribute("renderer") ?? "canvas") as "canvas" | "svg" | "html";
      let container: HTMLElement | undefined;
      if (renderer !== "canvas") {
        container = this._added = this.element.appendChild(doc.createElement("div")) as any;
      }
      source = new LottieSource(src, { renderer, container });
    } else if (type === "gif") source = new GifSource(src);
    else {
      const video = new VideoSource(src, { frameRate: rate, loop: this._timeline.loop, muted: this.element.hasAttribute("muted") });
      if (video.element) this._added = this.element.appendChild(video.element);
      source = video;
    }
    this._timeline.setSource(source, { frameRate: type === "video" ? undefined : rate });
  }

  private _loaded(error?: Error): void {
    if (error) {
      this.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, error.message));
      return;
    }
    const source = this._timeline.source!;
    if (!source.element) {
      const canvas = this.element.ownerDocument.createElement("canvas");
      canvas.width = source.width;
      canvas.height = source.height;
      canvas.style.display = "block";
      this._added = this._canvas = this.element.appendChild(canvas);
    }
    this._show();
    this.dispatchEvent(new Event(Event.COMPLETE));
  }

  /** Mostra o quadro atual. */
  private _show(): void {
    const timeline = this._timeline;
    const index = timeline.index;
    for (const frame of this._frameElements) {
      const visible = index >= frame.start && index < frame.start + frame.length;
      frame.element.style.display = visible ? "" : "none";
    }
    if (this._canvas) {
      const ctx = this._canvas.getContext("2d");
      ctx?.clearRect(0, 0, this._canvas.width, this._canvas.height);
      if (ctx) timeline.source!.draw(ctx, index + 1);
    } else if (timeline.source?.element && !timeline.source.native && !timeline.loading) {
      timeline.source.draw(null as unknown as CanvasRenderingContext2D, index + 1); // Lottie svg/html
    }
    this._seekAnimations();
  }

  private _seekAnimations(): void {
    if (!this._animations.length) return;
    const time = this._timeline.currentTime * 1000;
    for (const animation of this._animations) animation.currentTime = time;
  }

  /** @internal Um passo do laço da página (os testes chamam direto). */
  _advanceFrame(): void {
    this._timeline.advance();
    this._seekAnimations(); // suave: também entre quadros
  }

  override _sync(): void {
    if (this.element.isConnected) {
      if (this._incomplete) {
        const playing = this._timeline.playing;
        this.refresh();
        if (!playing) this._timeline.stop();
      }
      if (!this._ticker) {
        this._ticker = new EventDispatcher();
        this._ticker.addEventListener(Event.ENTER_FRAME, () => {
          if (this.element.isConnected) this._advanceFrame();
          else this._leave();
        });
      }
      // registrado antes do ADDED_TO_STAGE: o quadro avança antes dos ouvintes do usuário
      watchFrames(this._ticker, true);
    }
    super._sync();
  }

  override _leave(): void {
    if (this._ticker) watchFrames(this._ticker, false);
    this._timeline.source?.native?.pause();
    super._leave();
  }

  override _dispose(): void {
    if (this._ticker) watchFrames(this._ticker, false);
    this._timeline.dispose();
    this._added?.remove();
    super._dispose();
  }

  get currentFrame(): number { return this._timeline.currentFrame; }
  get totalFrames(): number { return this._timeline.count; }
  get framesLoaded(): number { return this._timeline.framesLoaded; }
  get isPlaying(): boolean { return this._timeline.playing; }
  get currentLabel(): string | null { return this._timeline.currentLabel; }
  get currentFrameLabel(): string | null { return this._timeline.currentFrameLabel; }
  get currentLabels(): FrameLabel[] { return this._timeline.currentLabels; }
  /** segundos */
  get currentTime(): number { return this._timeline.currentTime; }
  set currentTime(value: number) { this._timeline.seekTime(value); this._seekAnimations(); }
  get duration(): number { return this._timeline.duration; }
  get frameRate(): number { return this._timeline.frameRate; }
  set frameRate(value: number) { this._timeline.frameRate = value; }
  get loop(): boolean { return this._timeline.loop; }
  set loop(value: boolean) { this._timeline.setLoop(value); }
  get playbackRate(): number { return this._timeline.playbackRate; }
  set playbackRate(value: number) { this._timeline.playbackRate = value; }
  get src(): string { return this.element.getAttribute("src") ?? ""; }
  set src(value: string) {
    this.element.setAttribute("src", value);
    this.refresh();
  }

  play(): void { this._timeline.play(); }
  stop(): void { this._timeline.stop(); }
  gotoAndPlay(frame: number | string): void { this._timeline.goto(frame, true); this._seekAnimations(); }
  gotoAndStop(frame: number | string): void { this._timeline.goto(frame, false); this._seekAnimations(); }
  gotoTimeAndPlay(seconds: number): void { this._timeline.gotoTime(seconds, true); this._seekAnimations(); }
  gotoTimeAndStop(seconds: number): void { this._timeline.gotoTime(seconds, false); this._seekAnimations(); }
  nextFrame(): void { this._timeline.nextFrame(); this._seekAnimations(); }
  prevFrame(): void { this._timeline.prevFrame(); this._seekAnimations(); }
  addLabel(name: string, position: LabelPosition): void { this._timeline.addLabel(name, position); }
  addFrameScript(...args: (number | (() => void) | null)[]): void { this._timeline.addFrameScript(args); }
}

defaultTags.set(HtmlMovieClip, "sts-movieclip");
