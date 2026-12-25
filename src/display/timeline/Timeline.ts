/** Estado e regras da linha do tempo, sem saber como os quadros são mostrados. Interno. */
import { FrameLabel } from "../FrameLabel";
import { Scene } from "../Scene";
import type { FrameSource } from "./FrameSource";
import type { LabelPosition } from "./ITimeline";

export interface TimelineHost {
  /** `this` dos scripts de quadro. */
  owner: object;
  /** Mostra o quadro (índice base 0). */
  apply(index: number): void;
  /** Quadros por segundo de quem chama `advance`; undefined fora do palco. */
  stageRate(): number | undefined;
  /** A fonte terminou de carregar (`error` em falha). */
  loaded(error?: Error): void;
}

interface SceneInfo {
  name: string;
  offset: number;
  numFrames: number;
}

interface Label {
  name: string;
  frame: number;
}

type Pending = { frame: number | string; scene?: string | null } | { time: number };
type FrameScript = () => void;

const EPS = 1e-6;

export class Timeline {
  index = 0;
  playing = true;
  loop = true;
  /** Criado por um quadro durante o ciclo atual: ainda mostra o quadro 1 neste ciclo. */
  holdFrame = false;
  advancing = false;
  source: FrameSource | null = null;
  loading = false;
  private _count = 1;
  /** Duração fixa em segundos: o total de quadros segue o frameRate. */
  private _seconds: number | null = null;
  private _clipRate = 0;
  private _rate = 1;
  /** Fração já decorrida do quadro atual. */
  private _fraction = 0;
  private _volume = 1;
  private _sceneList: SceneInfo[] | null = null;
  private _baseLabels: [string, LabelPosition][] = [];
  private _userLabels = new Map<string, LabelPosition>();
  private _scripts = new Map<number, FrameScript>();
  private _deferred = false;
  private _running = false;
  private _queued = false;
  private _pending: Pending | null = null;

  constructor(private readonly host: TimelineHost) {}

  // ---- configuração

  /** Linha do tempo própria (quadros do autor), do início. */
  reset(options: {
    count: number;
    labels?: Record<string, LabelPosition>;
    scenes?: { name: string; numFrames: number }[];
    frameRate?: number;
    seconds?: number | null;
  }): void {
    this._release();
    this._count = Math.max(1, options.count);
    this._seconds = options.seconds ?? null;
    this._baseLabels = Object.entries(options.labels ?? {});
    this._sceneList = null;
    if (options.scenes) {
      let offset = 0;
      this._sceneList = options.scenes.map((s) => {
        const info = { name: s.name, offset, numFrames: s.numFrames };
        offset += s.numFrames;
        return info;
      });
    }
    this._clipRate = options.frameRate ?? 0;
    this._fraction = 0;
    this.index = 0;
    this.playing = true;
    this._pending = null;
    this.host.apply(0);
    this._deferred = this._scripts.has(0);
  }

  /** Troca os quadros por uma fonte assíncrona; até `ready`, há um quadro só. */
  setSource(source: FrameSource, options: { labels?: Record<string, LabelPosition>; frameRate?: number } = {}): void {
    this.reset({ count: 1, labels: options.labels, frameRate: options.frameRate });
    this.source = source;
    this.loading = true;
    source.ready.then(
      () => {
        if (this.source !== source) return;
        this.loading = false;
        this._count = Math.max(1, source.totalFrames);
        this._baseLabels = [...Object.entries(source.labels ?? {}), ...this._baseLabels];
        const native = source.native;
        if (native) {
          native.loop = this.loop;
          native.volume = this._volume;
          this._syncRate();
        }
        const pending = this._pending;
        this._pending = null;
        this._deferred = this._scripts.has(0) && !pending;
        this.host.apply(this.index);
        try {
          if (pending && "time" in pending) this._seekTime(pending.time);
          else if (pending) this._seekFrame(this.resolve(pending.frame, pending.scene));
        } catch (error) {
          this.host.loaded(error as Error);
          return;
        }
        this.host.loaded();
      },
      (error: unknown) => {
        if (this.source !== source) return;
        this.loading = false;
        this.playing = false;
        this.host.loaded(error instanceof Error ? error : new Error(String(error)));
      },
    );
  }

  private _release(): void {
    this.source?.native?.pause();
    this.source?.dispose?.();
    this.source = null;
    this.loading = false;
  }

  dispose(): void {
    this._release();
  }

  // ---- leitura

  get count(): number {
    if (this._seconds !== null) return Math.max(1, Math.round(this._seconds * this.frameRate));
    return this._count;
  }

  get framesLoaded(): number {
    return this.loading ? Math.max(1, this.source?.framesLoaded ?? 0) : this.count;
  }

  get frameRate(): number {
    return this._clipRate || (!this.loading && this.source?.frameRate) || this.host.stageRate() || 24;
  }

  set frameRate(value: number) {
    if (!(value > 0)) throw new RangeError("frameRate deve ser maior que zero.");
    this._clipRate = value;
    this._syncRate();
  }

  get playbackRate(): number {
    return this._rate;
  }

  set playbackRate(value: number) {
    if (!(value >= 0 && value < Infinity)) throw new RangeError("playbackRate deve ser um número >= 0.");
    this._rate = value;
    this._syncRate();
  }

  set volume(value: number) {
    this._volume = Math.min(1, Math.max(0, value));
    if (this.source?.native) this.source.native.volume = this._volume;
  }

  get volume(): number {
    return this._volume;
  }

  setLoop(value: boolean): void {
    this.loop = value;
    if (this.source?.native) this.source.native.loop = value;
  }

  private _native() {
    return this.loading ? null : (this.source?.native ?? null);
  }

  private _syncRate(): void {
    const native = this._native();
    if (!native) return;
    const factor = this._clipRate && this.source!.frameRate ? this._clipRate / this.source!.frameRate : 1;
    native.playbackRate = this._rate * factor;
  }

  /** Segundos do clipe por segundo da mídia nativa. */
  private _mediaScale(): number {
    return this._clipRate && this.source!.frameRate ? this.source!.frameRate / this._clipRate : 1;
  }

  private _durations(): readonly number[] | null {
    return this._clipRate ? null : (this.source?.durations ?? null);
  }

  private _length(index: number): number {
    return this._durations()?.[index] ?? 1 / this.frameRate;
  }

  private _start(index: number): number {
    const durations = this._durations();
    if (!durations) return index / this.frameRate;
    let time = 0;
    for (let i = 0; i < index; i++) time += durations[i]!;
    return time;
  }

  private _indexAt(seconds: number): number {
    const durations = this._durations();
    let index = 0;
    if (!durations) index = Math.floor(seconds * this.frameRate + EPS);
    else {
      let end = durations[0]!;
      while (index < durations.length - 1 && seconds >= end - EPS) end += durations[++index]!;
    }
    return Math.max(0, Math.min(index, this.count - 1));
  }

  get duration(): number {
    if (this.loading) return 0;
    return this._seconds ?? this._start(this.count);
  }

  get currentTime(): number {
    if (this.loading) return 0;
    const native = this._native();
    if (native) return native.currentTime * this._mediaScale();
    return this._start(this.index) + this._fraction * this._length(this.index);
  }

  // ---- comandos

  play(): void {
    const ended = !this.loop && !this.playing && this.count > 1 && this.index === this.count - 1;
    this.playing = true;
    if (ended) this._seekFrame(0);
  }

  stop(): void {
    this.playing = false;
    this._native()?.pause();
  }

  goto(frame: number | string, play: boolean, scene?: string | null): void {
    if (this.loading) {
      this._pending = { frame, scene };
      this.playing = play;
      return;
    }
    const index = this.resolve(frame, scene);
    this.playing = play;
    if (!play) this._native()?.pause();
    this._seekFrame(index);
  }

  gotoTime(seconds: number, play: boolean): void {
    this.playing = play;
    if (this.loading) {
      this._pending = { time: seconds };
      return;
    }
    if (!play) this._native()?.pause();
    this._seekTime(seconds);
  }

  seekTime(seconds: number): void {
    this.gotoTime(seconds, this.playing);
  }

  step(delta: number): void {
    this.goto(this.index - this._scene().offset + 1 + delta, false, this._scene().name);
  }

  nextFrame(): void {
    this.stop();
    this._seekFrame(Math.min(this.index + 1, this.count - 1));
  }

  prevFrame(): void {
    this.stop();
    this._seekFrame(Math.max(this.index - 1, 0));
  }

  private _seekFrame(index: number): void {
    this._fraction = 0;
    // meio milissegundo adiante: cai dentro do quadro pedido (o seek de vídeo é aproximado)
    this._native()?.seek(this._start(index) / this._mediaScale() + 0.0005);
    this._show(index);
  }

  private _seekTime(seconds: number): void {
    const time = Math.max(0, Math.min(Number(seconds) || 0, this.duration));
    const index = this._indexAt(time);
    this._fraction = Math.max(0, Math.min((time - this._start(index)) / this._length(index), 1 - EPS));
    this._native()?.seek(time / this._mediaScale());
    this._show(index);
  }

  private _show(index: number): void {
    if (index === this.index) return;
    this.index = index;
    this._deferred = false;
    this.host.apply(index);
    this._runScript();
  }

  // ---- avanço

  advance(): void {
    const hold = this.holdFrame;
    this.holdFrame = false;
    if (this._deferred) {
      this._deferred = false;
      this._runScript();
      return;
    }
    if (hold || !this.playing || this.loading) return;
    const count = this.count;
    const native = this._native();
    this.advancing = true;
    try {
      if (native) this._follow(count);
      else if (count > 1) this._elapse(count);
    } finally {
      this.advancing = false;
    }
  }

  /** Avanço pelo relógio do palco. */
  private _elapse(count: number): void {
    const stageRate = this.host.stageRate();
    let elapsed = this._fraction * this._length(this.index)
      + (stageRate ? this._rate / stageRate : this._rate * this._length(this.index));
    while (this.playing && elapsed >= this._length(this.index) - EPS) {
      if (this.index === count - 1 && !this.loop) {
        this.playing = false;
        break;
      }
      elapsed -= this._length(this.index);
      this._show((this.index + 1) % count);
    }
    this._fraction = this.playing ? Math.max(0, elapsed / this._length(this.index)) : 0;
  }

  /** A mídia toca sozinha; o quadro acompanha e os scripts dos quadros atravessados rodam. */
  private _follow(count: number): void {
    const native = this.source!.native!;
    if (this._rate === 0) return native.pause();
    const ended = !this.loop && native.ended;
    if (!ended) native.play();
    const target = ended ? count - 1 : Math.max(0, Math.min(Math.floor(native.currentTime * this.source!.frameRate + EPS), count - 1));
    if (target !== this.index && (target > this.index || this.loop)) {
      let i = this.index;
      do {
        i = (i + 1) % count;
        if (i !== target && !this._scripts.has(i)) continue;
        this._show(i);
        if (this.index !== i) return; // o script foi para outro quadro
        if (!this.playing) {
          native.seek(i / this.source!.frameRate + 0.0005);
          return;
        }
      } while (i !== target);
    }
    if (ended) {
      this.playing = false;
      native.pause();
    }
  }

  // ---- scripts

  addFrameScript(args: (number | FrameScript | null)[]): void {
    for (let i = 0; i + 1 < args.length; i += 2) {
      const index = args[i] as number;
      const script = args[i + 1] as FrameScript | null;
      // carregando, o total ainda não é conhecido
      if (index < 0 || (!this.loading && index >= this.count)) continue;
      if (script) {
        this._scripts.set(index, script);
        // Script do quadro atual roda no próximo ciclo de quadro (após o construtor).
        if (index === this.index) this._deferred = true;
      } else {
        this._scripts.delete(index);
      }
    }
  }

  private _runScript(): void {
    if (this._running) {
      this._queued = true;
      return;
    }
    this._running = true;
    try {
      let guard = 0;
      do {
        this._queued = false;
        this._scripts.get(this.index)?.call(this.host.owner);
      } while (this._queued && ++guard < 100);
    } finally {
      this._running = false;
      this._queued = false;
    }
  }

  // ---- rótulos e cenas

  addLabel(name: string, position: LabelPosition): void {
    this._userLabels.set(name, position);
  }

  private _labels(): Label[] {
    const all = new Map<string, LabelPosition>([...this._baseLabels, ...this._userLabels]);
    return Array.from(all, ([name, p]) => ({
      name,
      frame: typeof p === "number" ? p : "frame" in p ? p.frame : this._indexAt(p.time) + 1,
    })).sort((a, b) => a.frame - b.frame);
  }

  private _scenes(): SceneInfo[] {
    return this._sceneList ?? [{ name: "Scene 1", offset: 0, numFrames: this.count }];
  }

  private _scene(): SceneInfo {
    const scenes = this._scenes();
    for (let i = scenes.length - 1; i >= 0; i--) {
      if (this.index >= scenes[i]!.offset) return scenes[i]!;
    }
    return scenes[0]!;
  }

  get currentFrame(): number {
    return this.index - this._scene().offset + 1;
  }

  get currentLabel(): string | null {
    const scene = this._scene();
    let found: string | null = null;
    for (const label of this._labels()) {
      if (label.frame - 1 > this.index) break;
      if (label.frame - 1 >= scene.offset) found = label.name;
    }
    return found;
  }

  get currentFrameLabel(): string | null {
    return this._labels().find((l) => l.frame - 1 === this.index)?.name ?? null;
  }

  private _labelsOf(scene: SceneInfo): FrameLabel[] {
    return this._labels()
      .filter((l) => l.frame > scene.offset && l.frame <= scene.offset + scene.numFrames)
      .map((l) => new FrameLabel(l.name, l.frame - scene.offset));
  }

  private _toScene(s: SceneInfo): Scene {
    return new Scene(s.name, this._labelsOf(s), s.numFrames);
  }

  get currentLabels(): FrameLabel[] {
    return this._labelsOf(this._scene());
  }

  get currentScene(): Scene {
    return this._toScene(this._scene());
  }

  get scenes(): Scene[] {
    return this._scenes().map((s) => this._toScene(s));
  }

  nextScene(): void {
    const scenes = this._scenes();
    const next = scenes[scenes.findIndex((s) => s.offset === this._scene().offset) + 1];
    if (next) this._seekFrame(next.offset);
  }

  prevScene(): void {
    const scenes = this._scenes();
    const prev = scenes[scenes.findIndex((s) => s.offset === this._scene().offset) - 1];
    if (prev) this._seekFrame(prev.offset);
  }

  resolve(frame: number | string, sceneName?: string | null): number {
    let scene = this._scene();
    if (sceneName) {
      const found = this._scenes().find((s) => s.name === sceneName);
      if (!found) throw new Error(`ArgumentError: cena "${sceneName}" não encontrada.`);
      scene = found;
    }
    let num = Number(frame);
    if (typeof frame === "string" && (frame.trim() === "" || Number.isNaN(num))) {
      const inScene = (l: Label) => l.frame > scene.offset && l.frame <= scene.offset + scene.numFrames;
      const labels = this._labels();
      const label =
        labels.find((l) => l.name === frame && inScene(l)) ??
        (sceneName ? undefined : labels.find((l) => l.name === frame));
      if (!label) throw new Error(`ArgumentError: rótulo de quadro "${frame}" não encontrado.`);
      num = label.frame - scene.offset;
    }
    const index = scene.offset + Math.trunc(num || 1) - 1;
    return Math.max(0, Math.min(index, this.count - 1));
  }
}
