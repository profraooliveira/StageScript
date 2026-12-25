const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

interface Kind {
  size: number;
  read(view: DataView, offset: number): number;
  /** divisor dos inteiros normalizados */
  max: number;
}

const KINDS: Record<number, Kind> = {
  5120: { size: 1, max: 127, read: (v, o) => v.getInt8(o) },
  5121: { size: 1, max: 255, read: (v, o) => v.getUint8(o) },
  5122: { size: 2, max: 32767, read: (v, o) => v.getInt16(o, true) },
  5123: { size: 2, max: 65535, read: (v, o) => v.getUint16(o, true) },
  5125: { size: 4, max: 4294967295, read: (v, o) => v.getUint32(o, true) },
  5126: { size: 4, max: 1, read: (v, o) => v.getFloat32(o, true) },
};

/** Lê um accessor glTF (com stride, normalização e `sparse`) para um array de números. */
export function readAccessor(json: any, buffers: Uint8Array[], index: number): number[] {
  const accessor = json.accessors?.[index];
  if (!accessor) throw new Error(`accessor ${index} não existe`);
  const components = COMPONENTS[accessor.type];
  const kind = KINDS[accessor.componentType];
  if (!components || !kind) throw new Error(`accessor ${index} de tipo desconhecido`);
  const out = new Array<number>(accessor.count * components).fill(0);

  const read = (viewIndex: number, byteOffset: number, count: number, type: Kind, width: number, emit: (i: number, v: number) => void) => {
    const bufferView = json.bufferViews?.[viewIndex];
    const buffer = bufferView && buffers[bufferView.buffer];
    if (!buffer) throw new Error(`bufferView ${viewIndex} inválido`);
    const stride = bufferView.byteStride || width * type.size;
    const start = (bufferView.byteOffset ?? 0) + byteOffset;
    const end = count ? start + (count - 1) * stride + width * type.size : start;
    if (end > buffer.length) throw new Error(`accessor ${index} ultrapassa o buffer`);
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < width; c++) emit(i * width + c, type.read(view, start + i * stride + c * type.size));
    }
  };
  const value = (v: number): number => (accessor.normalized && kind.max !== 1 ? Math.max(-1, v / kind.max) : v);

  if (accessor.bufferView !== undefined) {
    read(accessor.bufferView, accessor.byteOffset ?? 0, accessor.count, kind, components, (i, v) => (out[i] = value(v)));
  }
  const sparse = accessor.sparse;
  if (sparse) {
    const targets: number[] = [];
    const { indices, values } = sparse;
    read(indices.bufferView, indices.byteOffset ?? 0, sparse.count, KINDS[indices.componentType]!, 1, (i, v) => (targets[i] = v));
    if (targets.some((t) => t >= accessor.count)) throw new Error(`accessor ${index}: índice sparse fora do intervalo`);
    read(values.bufferView, values.byteOffset ?? 0, sparse.count, kind, components, (i, v) => {
      out[targets[Math.floor(i / components)]! * components + (i % components)] = value(v);
    });
  }
  return out;
}
