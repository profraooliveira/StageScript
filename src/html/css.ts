/** Leitura/escrita das propriedades CSS individuais (translate/rotate/scale) e matriz 2×2. Interno. */
export type Matrix2 = [a: number, b: number, c: number, d: number];

export function readPair(value: string | undefined, fallback: number, repeat: boolean): [number, number] {
  const parts = (value ?? "").trim().split(/\s+/).map((p) => (p.endsWith("%") && repeat ? parseFloat(p) / 100 : parseFloat(p)));
  const x = Number.isFinite(parts[0]) ? parts[0]! : fallback;
  const y = Number.isFinite(parts[1]) ? parts[1]! : repeat ? x : fallback;
  return [x, y];
}

export function readAngle(value: string | undefined): number {
  const v = (value ?? "").trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  if (v.endsWith("turn")) return n * 360;
  if (v.endsWith("grad")) return n * 0.9;
  if (v.endsWith("rad")) return (n * 180) / Math.PI;
  return n;
}

/** Matriz R·S de um elemento, pelas propriedades inline. */
export function linearOf(element: Element): Matrix2 {
  const style: any = (element as any).style;
  const angle = (readAngle(style?.rotate) * Math.PI) / 180;
  const [sx, sy] = readPair(style?.scale, 1, true);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [cos * sx, sin * sx, -sin * sy, cos * sy];
}

export function multiply(p: Matrix2, q: Matrix2): Matrix2 {
  return [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3]];
}

/** Tamanho de layout, sem transformações. */
export function layoutSize(element: any): [number, number] {
  const pick = (offset: unknown, css: string | undefined, attr: string): number =>
    (offset as number) || (css?.endsWith("px") ? parseFloat(css) : 0) || parseFloat(element.getAttribute(attr) ?? "") || 0;
  return [
    pick(element.offsetWidth, element.style?.width, "width"),
    pick(element.offsetHeight, element.style?.height, "height"),
  ];
}
