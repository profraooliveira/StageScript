/** Contrato das fontes de quadros (vídeo, GIF, Lottie...) usadas pelos MovieClips. */

/** Reprodução própria da mídia (com áudio). Tempos em segundos da mídia. */
export interface NativePlayback {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  readonly currentTime: number;
  readonly ended: boolean;
  loop: boolean;
  playbackRate: number;
  volume: number;
}

export interface FrameSource {
  /** Resolve quando `totalFrames`/`width`/`height` valem; rejeita em falha de carga. */
  readonly ready: Promise<void>;
  readonly totalFrames: number;
  /** Quadros por segundo (média, quando os quadros têm durações diferentes). */
  readonly frameRate: number;
  readonly width: number;
  readonly height: number;
  /** Quadros já decodificados durante a carga. */
  readonly framesLoaded?: number;
  /** Duração de cada quadro em segundos, quando variam (GIF). */
  readonly durations?: readonly number[] | null;
  /** rótulo → quadro (base 1) vindos da mídia (marcadores Lottie). */
  readonly labels?: Record<string, number>;
  readonly native?: NativePlayback | null;
  /** Elemento que mostra a mídia sozinho dentro da página (`HtmlMovieClip`). */
  readonly element?: Element | null;
  /** Desenha o quadro (base 1) em (0,0), no tamanho natural. */
  draw(ctx: CanvasRenderingContext2D, frame: number): void;
  dispose?(): void;
}

export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type SurfaceFactory = (width: number, height: number) => Surface | null;

/** Canvas fora da tela; null fora do navegador. */
export const createSurface: SurfaceFactory = (width, height) => {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};
