import type { TextureSource } from "../display3D/textures/TextureBase";

const MAX_SIZE = 2048;

export const isPowerOfTwo = (v: number): boolean => v > 0 && (v & (v - 1)) === 0;

/** Potência de 2 mais próxima (limitada a 2048). */
export const nearestPowerOfTwo = (v: number): number =>
  Math.min(MAX_SIZE, 2 ** Math.round(Math.log2(Math.max(1, v))));

/** Devolve a fonte com as dimensões pedidas (canvas no navegador; vizinho mais próximo sem DOM). */
export function resizeSource(source: TextureSource, width: number, height: number): TextureSource {
  const sw = source.width ?? 0;
  const sh = source.height ?? 0;
  if (sw === width && sh === height) return source;
  const pixels = source._source ? undefined : (source.pixels ?? source.data);
  if (pixels) {
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = (Math.floor((y * sh) / height) * sw + Math.floor((x * sw) / width)) * 4;
        for (let c = 0; c < 4; c++) out[(y * width + x) * 4 + c] = pixels[from + c]!;
      }
    }
    return { width, height, pixels: out };
  }
  if (typeof document === "undefined") throw new Error("Redimensionar imagens exige um navegador");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(source._source as CanvasImageSource, 0, 0, width, height);
  return { width, height, _source: canvas };
}

export function toPowerOfTwo(source: TextureSource): TextureSource {
  const w = source.width;
  const h = source.height;
  if (w === undefined || h === undefined || (isPowerOfTwo(w) && isPowerOfTwo(h) && w <= MAX_SIZE && h <= MAX_SIZE)) {
    return source;
  }
  return resizeSource(source, nearestPowerOfTwo(w), nearestPowerOfTwo(h));
}
