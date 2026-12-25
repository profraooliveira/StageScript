import { TextureBase, type TextureSource } from "./TextureBase";
import type { Context3D } from "../Context3D";

export class CubeTexture extends TextureBase {
  /** @internal Use `Context3D.createCubeTexture`. */
  constructor(context: Context3D, size: number) {
    super(context, context._gl.TEXTURE_CUBE_MAP, size, size);
  }

  /** `side`: 0..5 = +X, -X, +Y, -Y, +Z, -Z. */
  uploadFromBitmapData(source: TextureSource, side: number, miplevel = 0): void {
    this._uploadSource(this._face(side), miplevel, source);
  }

  uploadFromByteArray(data: ArrayBufferLike | ArrayBufferView, byteArrayOffset: number, side: number, miplevel = 0): void {
    this._uploadBytes(this._face(side), miplevel, data, byteArrayOffset);
  }

  private _face(side: number): number {
    if (!Number.isInteger(side) || side < 0 || side > 5) throw new RangeError("side deve estar entre 0 e 5");
    return this._context._gl.TEXTURE_CUBE_MAP_POSITIVE_X + side;
  }
}
