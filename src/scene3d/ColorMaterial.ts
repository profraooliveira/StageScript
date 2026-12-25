import { Material } from "./Material";
import type { RenderEnvironment } from "./RenderEnvironment";
import { LIGHTING, LIT_VERTEX } from "./shaders";

const FRAGMENT = `${LIGHTING}
add ft6.xyz, ft3, fc5.yyy
mul ft6.xyz, ft6, fc0
mul ft7.xyz, fc2, ft2.y
add ft6.xyz, ft6, ft7
mul ft6.xyz, ft6, fc0.w
mov ft6.w, fc0.w
mov oc, ft6`;

/** Cor sólida com luz difusa e brilho Blinn-Phong. */
export class ColorMaterial extends Material {
  /** luz própria (0..1+): soma a cor do material, independente das luzes da cena */
  emissive = 0;

  constructor(color = 0xcccccc, alpha = 1) {
    super(color);
    this.alpha = alpha;
  }

  override _constants(env: RenderEnvironment): number[] {
    const data = super._constants(env);
    data[21] = this.emissive;
    return data;
  }

  override _sources() {
    return { key: "color", vertex: LIT_VERTEX, fragment: FRAGMENT };
  }
}
