import { createSurface, type FrameSource, type Surface, type SurfaceFactory } from "./FrameSource";

export interface LottieSourceOptions {
  /** `svg`/`html` só dentro da página (`HtmlMovieClip`), com `container`. Padrão: `canvas`. */
  renderer?: "canvas" | "svg" | "html";
  container?: Element;
  /** A biblioteca `lottie-web`, para não depender do `import()`. */
  lottie?: { loadAnimation(params: any): any };
  createSurface?: SurfaceFactory;
}

const INSTALL =
  'MovieClip com Lottie precisa do "lottie-web": instale com `npm install lottie-web` ou mapeie no importmap ' +
  '(<script type="importmap">{"imports":{"lottie-web":"https://esm.sh/lottie-web"}}</script>).';

async function loadLibrary(): Promise<NonNullable<LottieSourceOptions["lottie"]>> {
  try {
    const module: any = await import("lottie-web");
    return module.default ?? module;
  } catch (error) {
    throw new Error(INSTALL, { cause: error });
  }
}

function markerName(comment: string): string {
  try {
    const parsed = JSON.parse(comment);
    if (parsed?.name) return String(parsed.name);
  } catch {
    // comentário em texto simples
  }
  return comment.split(/\r|\n/)[0]!.trim();
}

/** Animação Lottie (bodymovin) como fonte de quadros; os marcadores viram rótulos. */
export class LottieSource implements FrameSource {
  readonly ready: Promise<void>;
  totalFrames = 1;
  frameRate = 0;
  width = 0;
  height = 0;
  labels: Record<string, number> = {};
  private _animation: any = null;
  private _surface: Surface | null = null;
  private _drawn = 0;
  private readonly _container: Element | null;

  constructor(data: string | object, options: LottieSourceOptions = {}) {
    this._container = options.container ?? null;
    this.ready = this._load(data, options);
    this.ready.catch(() => {});
  }

  get element(): Element | null { return this._container; }

  private async _load(data: string | object, options: LottieSourceOptions): Promise<void> {
    const renderer = options.renderer ?? "canvas";
    if (renderer !== "canvas" && !this._container) {
      throw new Error(`Lottie no palco só desenha com renderer "canvas" (recebido "${renderer}").`);
    }
    const lottie = options.lottie ?? (await loadLibrary());
    let json: any = data;
    if (typeof data === "string") {
      if (data.trimStart().startsWith("{")) json = JSON.parse(data);
      else {
        const response = await fetch(data);
        if (!response.ok) throw new Error(`Não foi possível carregar o Lottie: ${data}`);
        json = await response.json();
      }
    } else json = structuredClone(data); // o lottie altera o objeto recebido
    if (!json?.layers || !(json.op > (json.ip ?? 0))) throw new Error("JSON de Lottie inválido.");
    this.width = json.w;
    this.height = json.h;
    this.frameRate = json.fr;
    this.totalFrames = Math.max(1, Math.floor(json.op - (json.ip ?? 0)));
    for (const marker of json.markers ?? []) {
      const name = markerName(String(marker.cm ?? ""));
      if (name) this.labels[name] = Math.round(marker.tm) + 1;
    }
    const params: any = {
      renderer,
      loop: false,
      autoplay: false,
      animationData: json,
      assetsPath: typeof data === "string" && data.includes("/") ? data.slice(0, data.lastIndexOf("/") + 1) : "",
    };
    if (this._container) params.container = this._container;
    else {
      this._surface = (options.createSurface ?? createSurface)(this.width, this.height);
      params.rendererSettings = { context: this._surface?.getContext("2d"), clearCanvas: true, dpr: 1 };
    }
    const animation = (this._animation = lottie.loadAnimation(params));
    await new Promise<void>((resolve, reject) => {
      if (animation.isLoaded) return resolve();
      animation.addEventListener("DOMLoaded", () => resolve());
      animation.addEventListener("data_failed", () => reject(new Error("O lottie-web não carregou a animação.")));
    });
  }

  draw(ctx: CanvasRenderingContext2D, frame: number): void {
    if (!this._animation) return;
    if (this._drawn !== frame) {
      this._animation.goToAndStop(frame - 1, true);
      this._drawn = frame;
    }
    if (this._surface) ctx.drawImage(this._surface, 0, 0, this.width, this.height);
  }

  dispose(): void {
    this._animation?.destroy();
    this._animation = null;
  }
}
