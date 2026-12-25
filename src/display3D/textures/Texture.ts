import { TextureBase, type TextureSource } from "./TextureBase";
import type { Context3D } from "../Context3D";

export class Texture extends TextureBase {
  /** @internal Use `Context3D.createTexture`. */
  constructor(context: Context3D, width: number, height: number) {
    super(context, context._gl.TEXTURE_2D, width, height);
  }

  uploadFromBitmapData(source: TextureSource, miplevel = 0): void {
    this._uploadSource(this._target, miplevel, source);
  }

  /** `data` em BGRA (no lugar do ByteArray). */
  uploadFromByteArray(data: ArrayBufferLike | ArrayBufferView, byteArrayOffset: number, miplevel = 0): void {
    this._uploadBytes(this._target, miplevel, data, byteArrayOffset);
  }
}
