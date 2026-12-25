/**
 * `colorTransform` no desenho 2D: o objeto (com os filhos) é desenhado num canvas à parte, cada
 * pixel passa por `cor × multiplicador + offset` e o resultado volta para o contexto de destino.
 * Os canvases são reaproveitados, um por nível de aninhamento.
 */
import type { ColorTransform } from "../geom/ColorTransform";
import type { Rectangle } from "../geom/Rectangle";

const pools = new WeakMap<Document, (CanvasRenderingContext2D | null)[]>();
let depth = 0;

function layerAt(level: number): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  let layers = pools.get(document);
  if (!layers) pools.set(document, (layers = []));
  if (layers[level]) return layers[level]!;
  return (layers[level] = document.createElement("canvas").getContext("2d", { willReadFrequently: true }));
}

/** O `colorTransform` muda algum pixel? (`alphaMultiplier` já é o `alpha` do objeto.) */
export function changesColor(c: ColorTransform): boolean {
  return (
    c.redMultiplier !== 1 || c.greenMultiplier !== 1 || c.blueMultiplier !== 1 ||
    !!(c.redOffset || c.greenOffset || c.blueOffset || c.alphaOffset)
  );
}

/**
 * Chama `draw` numa camada e compõe o resultado em `ctx`, já transformado para o espaço do objeto;
 * `bounds` é a área do conteúdo nesse espaço. Devolve false (nada desenhado) quando não há como
 * criar a camada: sem DOM ou com um contexto que não informa a própria matriz.
 */
export function drawColored(
  ctx: CanvasRenderingContext2D,
  color: ColorTransform,
  bounds: Rectangle,
  draw: (target: CanvasRenderingContext2D) => void,
): boolean {
  const m = ctx.getTransform?.();
  const layer = m && layerAt(depth);
  if (!m || !layer) return false;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const [px, py] of [
    [bounds.x, bounds.y],
    [bounds.x + bounds.width, bounds.y],
    [bounds.x, bounds.y + bounds.height],
    [bounds.x + bounds.width, bounds.y + bounds.height],
  ] as const) {
    xs.push(m.a * px + m.c * py + m.e);
    ys.push(m.b * px + m.d * py + m.f);
  }
  // folga para o antialias e as pontas das linhas; só o que cabe no destino
  const PAD = 4;
  const left = Math.max(0, Math.floor(Math.min(...xs)) - PAD);
  const top = Math.max(0, Math.floor(Math.min(...ys)) - PAD);
  const width = Math.min(ctx.canvas?.width ?? Infinity, Math.ceil(Math.max(...xs)) + PAD) - left;
  const height = Math.min(ctx.canvas?.height ?? Infinity, Math.ceil(Math.max(...ys)) + PAD) - top;
  if (!(width > 0 && height > 0)) return true; // fora da tela ou vazio

  const canvas = layer.canvas;
  // atribuir o tamanho também limpa e restaura o estado do contexto
  canvas.width = width;
  canvas.height = height;
  layer.setTransform(m.a, m.b, m.c, m.d, m.e - left, m.f - top);
  depth++;
  try {
    draw(layer);
  } finally {
    depth--;
  }
  layer.setTransform(1, 0, 0, 1, 0, 0);
  apply(layer, color, width, height);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; // o alpha já foi aplicado no conteúdo da camada
  ctx.drawImage(canvas, left, top);
  ctx.restore();
  return true;
}

function apply(layer: CanvasRenderingContext2D, c: ColorTransform, width: number, height: number): void {
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  // cor sólida (`color = 0x...`): o próprio canvas faz, sem ler pixels
  if (!c.redMultiplier && !c.greenMultiplier && !c.blueMultiplier && !c.alphaOffset) {
    layer.globalAlpha = 1;
    layer.globalCompositeOperation = "source-in";
    layer.fillStyle = `rgb(${clamp(c.redOffset)}, ${clamp(c.greenOffset)}, ${clamp(c.blueOffset)})`;
    layer.fillRect(0, 0, width, height);
    return;
  }
  let image: ImageData;
  try {
    image = layer.getImageData(0, 0, width, height);
  } catch {
    return; // imagem de outra origem sem CORS: desenha sem a cor
  }
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue; // onde nada foi desenhado os offsets não valem
    data[i] = clamp(data[i]! * c.redMultiplier + c.redOffset);
    data[i + 1] = clamp(data[i + 1]! * c.greenMultiplier + c.greenOffset);
    data[i + 2] = clamp(data[i + 2]! * c.blueMultiplier + c.blueOffset);
    data[i + 3] = clamp(data[i + 3]! + c.alphaOffset);
  }
  layer.putImageData(image, 0, 0);
}
