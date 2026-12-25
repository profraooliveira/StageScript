import { ReflectiveMaterial } from "./ReflectiveMaterial";
import type { RenderEnvironment } from "./RenderEnvironment";
import { LIGHTING, LIT_VERTEX, REFLECTION } from "./shaders";

const FRAGMENT = `${LIGHTING}
${REFLECTION}
pow ft6.y, ft4.w, fc5.y
mul ft6.y, ft6.y, fc5.z
mul ft6.y, ft6.y, ft2.z
mul ft7.xyz, ft3, fc0
mul ft6.x, ft6.x, fc3.w
sub ft5.xyz, ft5, ft7
mul ft5.xyz, ft5, ft6.x
add ft7.xyz, ft7, ft5
mul ft5.xyz, fc0, ft6.y
add ft5.xyz, ft5, ft2.y
mul ft5.xyz, ft5, fc2
add ft7.xyz, ft7, ft5
mul ft7.xyz, ft7, fc0.w
mov ft7.w, fc0.w
mov oc, ft7`;

/**
 * Pintura automotiva: cor base, verniz com especular Blinn-Phong e reflexo com Fresnel.
 * `metallic` acrescenta um segundo lóbulo especular, largo e na cor da tinta.
 */
export class CarPaintMaterial extends ReflectiveMaterial {
  metallic: boolean;
  /** força e expoente do lóbulo metálico */
  flake = 0.6;
  flakeGloss = 8;

  constructor(color = 0xb01818, metallic = false) {
    super(color);
    this.metallic = metallic;
    this.specular = 0.8;
    this.gloss = 120;
    this.reflectivity = 0.8;
  }

  override _sources() {
    return { key: "carPaint", vertex: LIT_VERTEX, fragment: FRAGMENT };
  }

  override _constants(env: RenderEnvironment): number[] {
    const data = super._constants(env);
    data[21] = Math.max(1, this.flakeGloss);
    data[22] = this.metallic ? this.flake : 0;
    return data;
  }
}
