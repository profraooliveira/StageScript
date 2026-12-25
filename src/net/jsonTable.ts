/**
 * Registro das tabelas de campos usadas por `Json`. O compilador emite `__json(Classe, linhas)`;
 * classes TypeScript usam `Json.register`. Sem dependências: o compilador importa os helpers.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * `"n"` Number, `"i"`/`"u"` int/uint, `"s"` String, `"b"` Boolean, `"d"` Date, `"*"` sem conversão,
 * `"a"` Array sem elemento, `"x"` sem mapeamento, `[T]` lista, `() => Classe` classe (preguiçosa).
 */
export type JsonType = "n" | "i" | "u" | "s" | "b" | "d" | "*" | "a" | "x" | [JsonType] | (() => any);

/** `[propriedade, tipo, obrigatório?, nomeNoJson?]` */
export type JsonRow = [string, JsonType, (0 | 1)?, string?];

export interface JsonTable {
  rows: JsonRow[];
  dynamic: boolean;
}

const own = new WeakMap<Function, JsonTable>();
let merged = new WeakMap<Function, JsonTable>();

export function __json(type: Function, rows: JsonRow[], dynamic?: 0 | 1): void {
  own.set(type, { rows, dynamic: !!dynamic });
  merged = new WeakMap();
}

/** A tabela da classe somada às das superclasses; `undefined` se a própria classe não tem uma. */
export function tableOf(type: Function): JsonTable | undefined {
  let result = merged.get(type);
  if (result || !own.has(type)) return result;
  const rows = new Map<string, JsonRow>();
  let dynamic = false;
  const chain: JsonTable[] = [];
  for (let c: any = type; c && c !== Function.prototype; c = Object.getPrototypeOf(c)) {
    const table = own.get(c);
    if (table) chain.unshift(table);
  }
  for (const table of chain) {
    dynamic ||= table.dynamic;
    for (const row of table.rows) rows.set(row[0], row);
  }
  merged.set(type, (result = { rows: [...rows.values()], dynamic }));
  return result;
}
