/** 0xRRGGBB → [r, g, b] em 0..1, multiplicado por `scale`. */
export function rgb(color: number, scale = 1): [number, number, number] {
  return [(((color >> 16) & 255) / 255) * scale, (((color >> 8) & 255) / 255) * scale, ((color & 255) / 255) * scale];
}

/** Fatores lineares (glTF) → 0xRRGGBB em sRGB. */
export function linearToColor(r: number, g: number, b: number): number {
  const channel = (v: number): number => Math.round(255 * Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2));
  return (channel(r) << 16) | (channel(g) << 8) | channel(b);
}
