import { createSurface, type FrameSource, type Surface, type SurfaceFactory } from "./FrameSource";
import { decodeGif, frameSeconds, type GifFrame } from "./gifDecoder";

export interface GifSourceOptions {
  createSurface?: SurfaceFactory;
}

function typeOf(bytes: Uint8Array): string {
  if (bytes[0] === 0x89) return "image/png";
  if (bytes[0] === 0x52) return "image/webp";
  return "image/gif";
}

/**
 * GIF/APNG/WebP animado com quadros exatos. Usa `ImageDecoder` quando existe; sem ele,
 * só GIF (decodificador próprio).
 */
export class GifSource implements FrameSource {
  readonly ready: Promise<void>;
  width = 0;
  height = 0;
  readonly durations: number[] = [];
  private readonly _images: (ImageBitmap | Surface | undefined)[] = [];
  private _decoded: GifFrame[] = [];
  private readonly _surface: SurfaceFactory;

  constructor(source: string | Uint8Array, options: GifSourceOptions = {}) {
    this._surface = options.createSurface ?? createSurface;
    this.ready = this._load(source);
    this.ready.catch(() => {});
  }

  private async _load(source: string | Uint8Array): Promise<void> {
    let bytes: Uint8Array;
    if (typeof source === "string") {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`Não foi possível carregar a imagem: ${source}`);
      bytes = new Uint8Array(await response.arrayBuffer());
    } else bytes = source;
    const type = typeOf(bytes);
    const Decoder = (globalThis as any).ImageDecoder;
    if (Decoder && (await Decoder.isTypeSupported(type))) {
      const decoder = new Decoder({ data: bytes, type, preferAnimation: true });
      await decoder.tracks.ready;
      await decoder.completed;
      const count: number = decoder.tracks.selectedTrack.frameCount;
      for (let i = 0; i < count; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        this.width = image.displayWidth;
        this.height = image.displayHeight;
        this.durations.push(frameSeconds((image.duration ?? 0) / 1000));
        this._images.push(await createImageBitmap(image));
        image.close();
      }
      decoder.close();
      return;
    }
    if (type !== "image/gif") throw new Error("Este navegador não tem ImageDecoder: só GIF animado é suportado.");
    const gif = decodeGif(bytes);
    this.width = gif.width;
    this.height = gif.height;
    this._decoded = gif.frames;
    for (const frame of gif.frames) this.durations.push(frame.duration);
  }

  get totalFrames(): number { return Math.max(1, this.durations.length); }
  get framesLoaded(): number { return this.durations.length; }
  get frameRate(): number {
    const total = this.durations.reduce((sum, d) => sum + d, 0);
    return total ? this.durations.length / total : 0;
  }

  draw(ctx: CanvasRenderingContext2D, frame: number): void {
    let image = this._images[frame - 1];
    const decoded = this._decoded[frame - 1];
    if (!image && decoded) {
      const surface = this._surface(this.width, this.height);
      if (!surface) return;
      (surface.getContext("2d") as CanvasRenderingContext2D).putImageData(
        new ImageData(decoded.data, this.width, this.height), 0, 0);
      image = this._images[frame - 1] = surface;
    }
    if (image) ctx.drawImage(image, 0, 0);
  }

  dispose(): void {
    for (const image of this._images) (image as ImageBitmap | undefined)?.close?.();
    this._images.length = 0;
  }
}
