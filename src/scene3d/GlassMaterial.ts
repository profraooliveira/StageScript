import { ReflectiveMaterial } from "./ReflectiveMaterial";
import { LIGHTING, LIT_VERTEX, REFLECTION } from "./shaders";

// saída com alpha pré-multiplicado: o reflexo soma por cima do que está atrás
const FRAGMENT = `${LIGHTING}
${REFLECTION}
mul ft6.x, ft6.x, fc3.w
mul ft7.xyz, ft3, fc0
mul ft7.xyz, ft7, fc0.w
mul ft5.xyz, ft5, ft6.x
add ft7.xyz, ft7, ft5
mul ft5.xyz, fc2, ft2.y
add ft7.xyz, ft7, ft5
add ft7.w, fc0.w, ft6.x
sat ft7.w, ft7.w
mov oc, ft7`;

/** Vidro: transparência por `alpha` e reflexo com Fresnel. */
export class GlassMaterial extends ReflectiveMaterial {
  constructor(color = 0x9fc4d8, alpha = 0.3) {
    super(color);
    this.alpha = alpha;
    this.specular = 0.9;
    this.gloss = 200;
    this.doubleSided = false;
    this.fresnel = 0.06;
  }

  override get transparent(): boolean { return true; }

  override _sources() {
    return { key: "glass", vertex: LIT_VERTEX, fragment: FRAGMENT };
  }
}
