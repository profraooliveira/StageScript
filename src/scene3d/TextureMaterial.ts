import type { Context3D } from "../display3D/Context3D";
import { Context3DMipFilter } from "../display3D/Context3DMipFilter";
import { Context3DTextureFilter } from "../display3D/Context3DTextureFilter";
import { Context3DTextureFormat } from "../display3D/Context3DTextureFormat";
import { Context3DWrapMode } from "../display3D/Context3DWrapMode";
import type { Texture } from "../display3D/textures/Texture";
import type { TextureSource } from "../display3D/textures/TextureBase";
import { Material } from "./Material";
import { LIGHTING, LIT_VERTEX } from "./shaders";
import { toPowerOfTwo } from "./textureSource";

const FRAGMENT = `${LIGHTING}
tex ft6, v2, fs0 <2d,linear,repeat,miplinear>
sub ft7.x, ft6.w, fc5.w
kil ft7.x
mul ft6.xyz, ft6, fc0
mul ft6.xyz, ft6, ft3
mul ft7.xyz, fc2, ft2.y
mul ft7.xyz, ft7, ft6.w
add ft6.xyz, ft6, ft7
mul ft6, ft6, fc0.w
mov oc, ft6`;

const textures = new WeakMap<object, WeakMap<Context3D, Texture>>();

/** Textura (BitmapData ou imagem) multiplicada por `color`. Lados fora de potência de 2 são redimensionados. */
export class TextureMaterial extends Material {
  repeat = true;
  smooth = true;
  /** texels com alpha abaixo disto são descartados (alphaMode MASK) */
  alphaThreshold = 0;
  /** mistura o canal alpha da textura com o fundo */
  alphaBlending = false;
  private _source!: TextureSource;

  constructor(texture: TextureSource, color = 0xffffff) {
    super(color);
    this.texture = texture;
  }

  get texture(): TextureSource { return this._source; }
  set texture(value: TextureSource) { this._source = value; }

  override get transparent(): boolean { return this.alphaBlending || this.alpha < 1; }

  override _sources() {
    return { key: "texture", vertex: LIT_VERTEX, fragment: FRAGMENT };
  }

  override _constants(env: Parameters<Material["_constants"]>[0]): number[] {
    const data = super._constants(env);
    data[23] = this.alphaThreshold;
    return data;
  }

  override _textures(context: Context3D): void {
    let byContext = textures.get(this._source);
    if (!byContext) textures.set(this._source, (byContext = new WeakMap()));
    let texture = byContext.get(context);
    if (!texture) {
      const source = toPowerOfTwo(this._source);
      texture = context.createTexture(source.width!, source.height!, Context3DTextureFormat.BGRA, false);
      texture.uploadFromBitmapData(source);
      byContext.set(context, texture);
    }
    context.setTextureAt(0, texture);
    context.setSamplerStateAt(
      0,
      this.repeat ? Context3DWrapMode.REPEAT : Context3DWrapMode.CLAMP,
      this.smooth ? Context3DTextureFilter.LINEAR : Context3DTextureFilter.NEAREST,
      this.smooth ? Context3DMipFilter.MIPLINEAR : Context3DMipFilter.MIPNONE,
    );
  }
}
