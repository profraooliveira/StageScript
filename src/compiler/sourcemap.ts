/** Source map (v3): leva as posições do JavaScript emitido de volta ao arquivo original. */

/** Um ponto do mapa; linhas e colunas a partir de zero. */
export interface Segment {
  line: number;
  column: number;
  sourceLine: number;
  sourceColumn: number;
}

export interface SourceMap {
  version: 3;
  sources: string[];
  sourcesContent: string[];
  names: string[];
  mappings: string;
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decode(mappings: string): [line: number, column: number, sourceLine: number, sourceColumn: number][] {
  const out: [number, number, number, number][] = [];
  let source = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  mappings.split(";").forEach((group, line) => {
    let column = 0;
    for (const segment of group.split(",")) {
      const values: number[] = [];
      let value = 0;
      let shift = 0;
      for (const char of segment) {
        const digit = DIGITS.indexOf(char);
        value += (digit & 31) << shift;
        if (digit & 32) shift += 5;
        else {
          values.push(value & 1 ? -(value >>> 1) : value >>> 1);
          value = shift = 0;
        }
      }
      if (!values.length) continue;
      column += values[0]!;
      if (values.length < 4) continue;
      source += values[1]!;
      sourceLine += values[2]!;
      sourceColumn += values[3]!;
      out.push([line, column, sourceLine, sourceColumn]);
    }
  });
  return out;
}

function vlq(n: number): string {
  let rest = n < 0 ? (-n << 1) | 1 : n << 1;
  let out = "";
  do {
    let digit = rest & 31;
    rest >>>= 5;
    if (rest) digit |= 32;
    out += DIGITS[digit];
  } while (rest);
  return out;
}

const lineStarts = (text: string): number[] => {
  const out = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
  return out;
};

function lineOf(starts: number[], pos: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Compõe o mapa do TypeScript (JS → fonte final, já reescrita) com as passadas do compilador
 * (fonte final → arquivo original).
 */
export function composeMap(tsMap: string, final: string, original: string, passes: { toOriginal(pos: number): number }[]): Segment[] {
  const finalStarts = lineStarts(final);
  const starts = lineStarts(original);
  return decode((JSON.parse(tsMap) as { mappings: string }).mappings).map(([line, column, fromLine, fromColumn]) => {
    let pos = (finalStarts[fromLine] ?? final.length) + fromColumn;
    for (let i = passes.length - 1; i >= 0; i--) pos = passes[i]!.toOriginal(pos);
    const sourceLine = lineOf(starts, pos);
    return { line, column, sourceLine, sourceColumn: pos - starts[sourceLine]! };
  });
}

export interface MappedPart {
  source: string;
  content: string;
  segments: Segment[];
}

/** Um único mapa para o bundle; os segmentos já vêm com as posições no arquivo final. */
export function joinMaps(parts: MappedPart[]): SourceMap {
  const all = parts.flatMap((part, source) => part.segments.map((s) => ({ ...s, source })));
  all.sort((a, b) => a.line - b.line || a.column - b.column);
  let line = 0;
  let column = 0;
  let source = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  let mappings = "";
  let first = true;
  for (const s of all) {
    if (s.line !== line) {
      mappings += ";".repeat(s.line - line);
      line = s.line;
      column = 0;
      first = true;
    }
    if (!first) mappings += ",";
    first = false;
    mappings += vlq(s.column - column) + vlq(s.source - source) + vlq(s.sourceLine - sourceLine) + vlq(s.sourceColumn - sourceColumn);
    ({ column, source, sourceLine, sourceColumn } = s);
  }
  return { version: 3, sources: parts.map((p) => p.source), sourcesContent: parts.map((p) => p.content), names: [], mappings };
}
