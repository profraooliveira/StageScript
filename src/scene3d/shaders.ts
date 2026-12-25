/**
 * AGAL 1 compartilhado pelos materiais. Constantes:
 * vc0 MVP, vc4 model, vc8 matriz normal.
 * fc0 cor+alpha, fc1 direção para a luz, fc2 cor da luz (w: expoente especular),
 * fc3 ambiente (w: refletividade), fc4 posição da câmera (w: F0),
 * fc5 (especular, expoente 2, especular 2, corte de alpha), fc6 (1,1,-1,0), fc7 (0, 1, 5, 1-F0).
 */
export const LIT_VERTEX = `m44 op, va0, vc0
m44 v0, va0, vc4
m33 v1.xyz, va1, vc8
mov v2, va2`;

/** ft0 = N, ft1 = V, ft2 = (N·L, especular, N·L>0, N·V), ft3 = luz difusa, ft4 = H (w: N·H). */
export const LIGHTING = `nrm ft0.xyz, v1
sub ft1.xyz, fc4, v0
nrm ft1.xyz, ft1
dp3 ft2.x, ft0, fc1
sat ft2.x, ft2.x
mul ft3.xyz, fc2, ft2.x
add ft3.xyz, ft3, fc3
add ft4.xyz, ft1, fc1
nrm ft4.xyz, ft4
dp3 ft4.w, ft0, ft4
sat ft4.w, ft4.w
slt ft2.z, fc7.x, ft2.x
pow ft2.y, ft4.w, fc2.w
mul ft2.y, ft2.y, fc5.x
mul ft2.y, ft2.y, ft2.z`;

/** ft5 = cor do cubemap na direção refletida, ft6.x = Fresnel (Schlick). Usa fs0 cúbico. */
export const REFLECTION = `dp3 ft2.w, ft0, ft1
sat ft2.w, ft2.w
mul ft5.xyz, ft0, ft2.w
add ft5.xyz, ft5, ft5
sub ft5.xyz, ft5, ft1
mul ft5.xyz, ft5, fc6
tex ft5, ft5, fs0 <cube,linear,clamp>
sub ft6.x, fc7.y, ft2.w
pow ft6.x, ft6.x, fc7.z
mul ft6.x, ft6.x, fc7.w
add ft6.x, ft6.x, fc4.w`;
