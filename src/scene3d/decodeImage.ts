import type { TextureSource } from "../display3D/textures/TextureBase";
import { nearestPowerOfTwo } from "./textureSource";

export type ImageDecoder = (bytes: Uint8Array, mimeType: string) => Promise<TextureSource>;

/** Decodifica PNG/JPEG no navegador para um canvas com lados em potência de 2. */
export const decodeImage: ImageDecoder = async (bytes, mimeType) => {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    throw new Error("decodificar imagens exige um navegador");
  }
  const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType }));
  const canvas = document.createElement("canvas");
  canvas.width = nearestPowerOfTwo(bitmap.width);
  canvas.height = nearestPowerOfTwo(bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { _source: canvas, width: canvas.width, height: canvas.height };
};
