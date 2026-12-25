/** Decodificador de GIF87a/89a: devolve cada quadro já composto em RGBA. */

export interface GifFrame {
  /** RGBA, largura × altura da tela do GIF. */
  data: Uint8ClampedArray<ArrayBuffer>;
  /** segundos */
  duration: number;
}

export interface Gif {
  width: number;
  height: number;
  frames: GifFrame[];
}

/** Como os navegadores: atrasos de até 10 ms valem 100 ms. */
export function frameSeconds(milliseconds: number): number {
  return milliseconds <= 10 ? 0.1 : milliseconds / 1000;
}

function lzw(data: Uint8Array, minSize: number, pixels: number): Uint8Array {
  const clear = 1 << minSize;
  const end = clear + 1;
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  const out = new Uint8Array(pixels);
  let size = minSize + 1;
  let next = end + 1;
  let previous = -1;
  let first = 0;
  let bits = 0;
  let count = 0;
  let at = 0;
  for (let i = 0; i < data.length && at < pixels; ) {
    while (count < size && i < data.length) {
      bits |= data[i++]! << count;
      count += 8;
    }
    if (count < size) break;
    let code = bits & ((1 << size) - 1);
    bits >>>= size;
    count -= size;
    if (code === clear) {
      size = minSize + 1;
      next = end + 1;
      previous = -1;
      continue;
    }
    if (code === end || code > next || (previous < 0 && code >= clear)) break;
    const current = code;
    let depth = 0;
    if (code === next) {
      stack[depth++] = first;
      code = previous;
    }
    while (code >= clear) {
      stack[depth++] = suffix[code]!;
      code = prefix[code]!;
    }
    first = code;
    stack[depth++] = code;
    while (depth && at < pixels) out[at++] = stack[--depth]!;
    if (previous >= 0 && next < 4096) {
      prefix[next] = previous;
      suffix[next] = first;
      next++;
      if (next === 1 << size && size < 12) size++;
    }
    previous = current;
  }
  return out;
}

export function decodeGif(bytes: Uint8Array): Gif {
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "GIF8") throw new Error("O arquivo não é um GIF.");
  let at = 6;
  const byte = (): number => {
    if (at >= bytes.length) throw new Error("GIF truncado.");
    return bytes[at++]!;
  };
  const word = (): number => byte() | (byte() << 8);
  const table = (flags: number): Uint8Array | null => {
    if (!(flags & 0x80)) return null;
    const length = 3 * (2 << (flags & 7));
    at += length;
    return bytes.subarray(at - length, at);
  };
  const blocks = (): Uint8Array => {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let n = byte(); n; n = byte()) {
      parts.push(bytes.subarray(at, at + n));
      total += n;
      at += n;
    }
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    return joined;
  };

  const width = word();
  const height = word();
  const screenFlags = byte();
  at += 2; // cor de fundo e proporção: como os navegadores, o fundo é transparente
  const global = table(screenFlags);
  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames: GifFrame[] = [];
  let delay = 0;
  let transparent = -1;
  let disposal = 0;

  while (at < bytes.length) {
    const block = byte();
    if (block === 0x3b) break;
    if (block === 0x21) {
      const label = byte();
      const data = blocks();
      if (label === 0xf9 && data.length >= 4) {
        disposal = (data[0]! >> 2) & 7;
        transparent = data[0]! & 1 ? data[3]! : -1;
        delay = (data[1]! | (data[2]! << 8)) * 10;
      }
      continue;
    }
    if (block !== 0x2c) throw new Error("GIF inválido.");
    const left = word();
    const top = word();
    const w = word();
    const h = word();
    const flags = byte();
    const colors = table(flags) ?? global;
    const minSize = byte();
    if (!colors || minSize < 1 || minSize > 11) throw new Error("GIF inválido.");
    const indexes = lzw(blocks(), minSize, w * h);

    const before = disposal === 3 ? canvas.slice() : null;
    const interlaced = flags & 0x40;
    const rows: number[] = [];
    if (interlaced) {
      for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]] as const) {
        for (let y = start; y < h; y += step) rows.push(y);
      }
    }
    for (let row = 0; row < h; row++) {
      const y = top + (interlaced ? rows[row]! : row);
      if (y >= height) continue;
      for (let x = 0; x < w && left + x < width; x++) {
        const index = indexes[row * w + x]!;
        if (index === transparent) continue;
        const out = (y * width + left + x) * 4;
        canvas[out] = colors[index * 3] ?? 0;
        canvas[out + 1] = colors[index * 3 + 1] ?? 0;
        canvas[out + 2] = colors[index * 3 + 2] ?? 0;
        canvas[out + 3] = 255;
      }
    }
    frames.push({ data: canvas.slice(), duration: frameSeconds(delay) });

    if (disposal === 2) {
      for (let y = top; y < Math.min(top + h, height); y++) {
        canvas.fill(0, (y * width + left) * 4, (y * width + Math.min(left + w, width)) * 4);
      }
    } else if (before) canvas.set(before);
    delay = 0;
    transparent = -1;
    disposal = 0;
  }
  if (!frames.length) throw new Error("GIF sem quadros.");
  return { width, height, frames };
}
