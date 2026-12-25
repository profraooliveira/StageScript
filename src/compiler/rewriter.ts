/** Edições de texto com mapeamento de posições de volta ao texto original. */

interface Edit {
  start: number;
  end: number;
  text: string;
  order: number;
}

export interface Rewritten {
  text: string;
  /** posição no texto novo → posição no texto original */
  toOriginal(pos: number): number;
}

export class Rewriter {
  private edits: Edit[] = [];
  constructor(readonly source: string) {}

  /** Substitui [start, end) preservando a quantidade de quebras de linha. */
  replace(start: number, end: number, text: string): void {
    const missing = count(this.source.slice(start, end)) - count(text);
    this.edits.push({ start, end, text: text + "\n".repeat(Math.max(0, missing)), order: this.edits.length });
  }

  insert(pos: number, text: string): void {
    this.edits.push({ start: pos, end: pos, text, order: this.edits.length });
  }

  apply(): Rewritten {
    const sorted = [...this.edits].sort((a, b) => a.start - b.start || a.end - b.end || a.order - b.order);
    const segments: { at: number; orig: number; copied: boolean }[] = [];
    let out = "";
    let last = 0;
    for (const e of sorted) {
      if (e.start < last) continue;
      segments.push({ at: out.length, orig: last, copied: true });
      out += this.source.slice(last, e.start);
      segments.push({ at: out.length, orig: e.start, copied: false });
      out += e.text;
      last = e.end;
    }
    segments.push({ at: out.length, orig: last, copied: true });
    out += this.source.slice(last);
    return {
      text: out,
      toOriginal(pos: number): number {
        let lo = 0;
        let hi = segments.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (segments[mid]!.at <= pos) lo = mid;
          else hi = mid - 1;
        }
        const s = segments[lo]!;
        return s.copied ? s.orig + (pos - s.at) : s.orig;
      },
    };
  }
}

function count(s: string): number {
  let n = 0;
  for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", i + 1)) n++;
  return n;
}
