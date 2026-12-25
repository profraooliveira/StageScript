const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** Separa um `.glb` em JSON e bloco binário; um `.gltf` passa direto como JSON. */
export function readGLB(bytes: Uint8Array): { json: string; bin: Uint8Array | null } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC) return { json: decoder.decode(bytes), bin: null };
  if (view.getUint32(4, true) !== 2) throw new Error("apenas glTF 2.0 é suportado");
  let json = "";
  let bin: Uint8Array | null = null;
  const length = Math.min(view.getUint32(8, true), bytes.length);
  for (let offset = 12; offset + 8 <= length; ) {
    const size = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (offset + 8 + size > bytes.length) throw new Error("GLB truncado");
    const chunk = bytes.subarray(offset + 8, offset + 8 + size);
    if (type === JSON_CHUNK) json = decoder.decode(chunk);
    else if (type === BIN_CHUNK) bin ??= chunk;
    offset += 8 + size;
  }
  if (!json) throw new Error("GLB sem bloco JSON");
  return { json, bin };
}
