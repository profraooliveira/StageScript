import type { Context3D } from "../display3D/Context3D";
import { Context3DTextureFormat } from "../display3D/Context3DTextureFormat";
import type { CubeTexture } from "../display3D/textures/CubeTexture";
import type { TextureSource } from "../display3D/textures/TextureBase";
import { rgb } from "./color";
import { nearestPowerOfTwo, resizeSource } from "./textureSource";

/**
 * Cubemap de 6 imagens (BitmapData ou fontes de textura): +X direita, -X esquerda, +Y cima,
 * -Y baixo, +Z frente (o que a câmera padrão enxerga), -Z trás. Tamanhos são ajustados a potência de 2.
 */
export class EnvironmentMap {
  private _faces: TextureSource[];
  private _size: number;
  private _cache = new WeakMap<Context3D, CubeTexture>();

  constructor(posX: TextureSource, negX: TextureSource, posY: TextureSource, negY: TextureSource, posZ: TextureSource, negZ: TextureSource) {
    const faces = [posX, negX, posY, negY, posZ, negZ];
    this._size = nearestPowerOfTwo(Math.max(posX.width ?? 1, posX.height ?? 1));
    this._faces = faces.map((face) => resizeSource(face, this._size, this._size));
  }

  get size(): number { return this._size; }

  /** Céu sintético: degradê do chão ao zênite com um "sol" de estúdio para dar brilho aos reflexos. */
  static gradient(sky = 0x8fb7e8, horizon = 0xf2f2f2, ground = 0x3a3530, size = 32): EnvironmentMap {
    const colors = [rgb(sky, 255), rgb(horizon, 255), rgb(ground, 255)] as const;
    const face = (side: number): TextureSource => {
      const pixels = new Uint8Array(size * size * 4);
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const a = ((i + 0.5) / size) * 2 - 1;
          const b = ((j + 0.5) / size) * 2 - 1;
          // altura da direção amostrada por este texel
          const y = side === 2 ? 1 : side === 3 ? -1 : -b;
          const height = y / Math.sqrt(1 + a * a + (side === 2 || side === 3 ? b * b : y * y));
          const [from, to, t] =
            height >= 0 ? [colors[1], colors[0], Math.sqrt(height)] : [colors[1], colors[2], Math.min(1, -height * 6)];
          const sun = side === 2 && a * a + b * b < 0.12 ? 1 : 0;
          const o = (j * size + i) * 4;
          for (let c = 0; c < 3; c++) pixels[o + c] = sun ? 255 : from[c]! + (to[c]! - from[c]!) * t;
          pixels[o + 3] = 255;
        }
      }
      return { width: size, height: size, pixels };
    };
    return new EnvironmentMap(face(0), face(1), face(2), face(3), face(4), face(5));
  }

  /** @internal */
  _texture(context: Context3D): CubeTexture {
    let texture = this._cache.get(context);
    if (!texture) {
      texture = context.createCubeTexture(this._size, Context3DTextureFormat.BGRA, false);
      this._faces.forEach((face, side) => texture!.uploadFromBitmapData(face, side));
      this._cache.set(context, texture);
    }
    return texture;
  }
}
