/** JSON tipado: `decode` devolve instâncias das classes, pelas tabelas de campos (`jsonTable.ts`). */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { JsonError } from "./JsonError";
import { __json, tableOf, type JsonRow, type JsonTable, type JsonType } from "./jsonTable";

/** Classe de destino. O compilador reconhece o nome deste apelido nas assinaturas. */
export type JsonClass<T> = new (...args: any[]) => T;
/** Valor que será codificado. O compilador reconhece o nome deste apelido nas assinaturas. */
export type JsonBody = any;

export interface JsonOptions {
  /** faz conversões seguras e avisa, em vez de lançar erro de tipo */
  tolerant?: boolean;
  onWarning?: (warning: JsonError) => void;
}

/** Tipo de um campo em `Json.register`. */
export type JsonFieldType =
  | "Number"
  | "int"
  | "uint"
  | "String"
  | "Boolean"
  | "Date"
  | "Array"
  | "Object"
  | "*"
  | [JsonFieldType]
  | Function;
export type JsonField = JsonFieldType | { type: JsonFieldType; name?: string; required?: boolean };

const CODES: Record<string, JsonType> = {
  Number: "n",
  int: "i",
  uint: "u",
  String: "s",
  Boolean: "b",
  Date: "d",
  Array: "a",
  Object: "*",
  "*": "*",
};
const NATIVE = new Map<unknown, JsonType>([
  [Number, "n"],
  [String, "s"],
  [Boolean, "b"],
  [Date, "d"],
  [Array, "a"],
  [Object, "*"],
]);

function fieldType(type: JsonFieldType): JsonType {
  if (Array.isArray(type)) return [fieldType(type[0])];
  if (typeof type === "string") {
    const code = CODES[type];
    if (!code) throw new JsonError(`Json.register: tipo desconhecido "${type}"`);
    return code;
  }
  const native = NATIVE.get(type);
  if (native) return native;
  // arrow functions não têm `prototype`: são referências preguiçosas a uma classe
  return (type as any).prototype ? () => type : (type as () => any);
}

const MISMATCH = Symbol("mismatch");

interface Context {
  tolerant: boolean;
  warn: (warning: JsonError) => void;
}

function context(options?: JsonOptions): Context {
  return {
    tolerant: !!options?.tolerant,
    warn: options?.onWarning ?? ((warning) => console.warn(warning.message)),
  };
}

/** Nome do tipo de um valor, como aparece nas mensagens. */
function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return "Array";
  if (value instanceof Date) return "Date";
  const name = typeof value;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function typeName(type: JsonType): string {
  if (Array.isArray(type)) return `Vector.<${typeName(type[0])}>`;
  if (typeof type === "function") return type()?.name ?? "classe";
  return { n: "Number", i: "int", u: "uint", s: "String", b: "Boolean", d: "Date", "*": "*", a: "Array", x: "?" }[type];
}

const where = (path: string): string => path || "(raiz)";
const join = (path: string, key: string): string => (path ? `${path}.${key}` : key);

function mismatch(path: string, expected: string, value: unknown, detail?: string): JsonError {
  const received = kindOf(value);
  return new JsonError(`${where(path)}: esperado ${expected}, veio ${detail ?? received}`, path, expected, received);
}

/** Modo estrito: lança. Tolerante: avisa e devolve `MISMATCH` (o valor padrão fica). */
function reject(ctx: Context, error: JsonError): typeof MISMATCH {
  if (!ctx.tolerant) throw error;
  ctx.warn(error);
  return MISMATCH;
}

function converted<T>(ctx: Context, error: JsonError, value: T): T {
  ctx.warn(error);
  return value;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);

const ISO = /^(\d{4})-(\d\d)-(\d\d)(T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/;

function parseDate(value: unknown): Date | undefined {
  let date: Date;
  if (typeof value === "number") date = new Date(value);
  else if (value instanceof Date) date = new Date(value.getTime());
  else {
    const match = typeof value === "string" ? ISO.exec(value) : null;
    if (!match) return undefined;
    const [, year, month, day] = match;
    // o `Date` do JS aceita 30 de fevereiro e passa para março
    const last = new Date(Date.UTC(2000, Number(month), 0));
    last.setUTCFullYear(Number(year), Number(month), 0);
    if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > last.getUTCDate()) return undefined;
    date = new Date(value as string);
  }
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Valor do campo convertido para `type`, ou `MISMATCH` (só no modo tolerante). */
function convert(ctx: Context, type: JsonType, value: any, path: string): any {
  if (typeof type === "function") {
    if (value === null) return null;
    if (!isObject(value)) return reject(ctx, mismatch(path, typeName(type), value));
    return build(ctx, type(), value, path);
  }
  if (Array.isArray(type)) {
    if (value === null) return null;
    if (!Array.isArray(value)) return reject(ctx, mismatch(path, "Array", value));
    return list(ctx, type[0], value, path);
  }
  const error = (): JsonError => mismatch(path, typeName(type), value);
  switch (type) {
    case "*":
      return value;
    case "a":
      return value === null || Array.isArray(value) ? value : reject(ctx, error());
    case "s":
      if (value === null || typeof value === "string") return value;
      if (ctx.tolerant && (typeof value === "number" || typeof value === "boolean")) return converted(ctx, error(), String(value));
      return reject(ctx, error());
    case "n":
      if (typeof value === "number") return value;
      if (value === null) return NaN;
      if (ctx.tolerant && typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
        return converted(ctx, error(), Number(value));
      }
      return reject(ctx, error());
    case "i":
    case "u": {
      const min = type === "i" ? -2147483648 : 0;
      const max = type === "i" ? 2147483647 : 4294967295;
      const fits = typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
      if (fits) return value;
      const problem = typeof value === "number" ? mismatch(path, typeName(type), value, `Number ${value}`) : error();
      const numeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value)));
      if (!ctx.tolerant || !numeric) return reject(ctx, problem);
      return converted(ctx, problem, type === "i" ? Number(value) | 0 : Number(value) >>> 0);
    }
    case "b":
      if (typeof value === "boolean") return value;
      if (ctx.tolerant && (value === 1 || value === "true")) return converted(ctx, error(), true);
      if (ctx.tolerant && (value === 0 || value === "false")) return converted(ctx, error(), false);
      return reject(ctx, error());
    case "d": {
      if (value === null) return null;
      const date = parseDate(value);
      if (date) return date;
      return reject(ctx, mismatch(path, "Date", value, typeof value === "string" ? `String ${JSON.stringify(value)}` : undefined));
    }
    default:
      if (value === null) return null;
      return reject(ctx, new JsonError(`${where(path)}: campo sem mapeamento JSON; marque-o com [Transient]`, path, "?", kindOf(value)));
  }
}

function list(ctx: Context, type: JsonType, values: any[], path: string): any[] {
  const fallback = type === "n" ? NaN : type === "i" || type === "u" ? 0 : type === "b" ? false : null;
  return values.map((value, i) => {
    const item = convert(ctx, type, value, `${path}[${i}]`);
    return item === MISMATCH ? fallback : item;
  });
}

function tableFor(type: Function, path: string): JsonTable {
  const table = tableOf(type);
  if (table) return table;
  const name = type?.name || "classe";
  throw new JsonError(
    `${where(path)}: ${name} não tem tabela de campos: marque a classe com [Json] ou use Json.register`,
    path,
    name,
    "",
  );
}

/** Há um `get` sem `set` para a propriedade? */
function readOnly(instance: object, name: string): boolean {
  for (let p = instance; p; p = Object.getPrototypeOf(p)) {
    const descriptor = Object.getOwnPropertyDescriptor(p, name);
    if (descriptor) return !!descriptor.get && !descriptor.set;
  }
  return false;
}

/** Propriedades de uma instância recém-criada: o que é membro declarado numa classe `dynamic`. */
const declared = new WeakMap<Function, Set<string>>();

function build(ctx: Context, type: any, data: Record<string, unknown>, path: string): any {
  const table = tableFor(type, path);
  let instance: any;
  try {
    instance = new type();
  } catch (cause) {
    const error = new JsonError(`${where(path)}: o construtor de ${type.name} falhou: ${(cause as Error)?.message ?? cause}`, path, type.name, "");
    (error as { cause?: unknown }).cause = cause;
    throw error;
  }
  if (table.dynamic) declared.set(type, new Set(Object.keys(instance)));
  const known = new Set<string>();
  for (const [property, fieldType, required, alias] of table.rows) {
    const name = alias ?? property;
    known.add(name);
    const value = Object.prototype.hasOwnProperty.call(data, name) ? data[name] : undefined;
    const at = join(path, name);
    if (value === undefined) {
      if (required) throw new JsonError(`${at}: campo obrigatório ausente`, at, typeName(fieldType), "ausente");
      continue;
    }
    if (readOnly(instance, property)) continue;
    const result = convert(ctx, fieldType, value, at);
    if (result !== MISMATCH) instance[property] = result;
  }
  if (table.dynamic) {
    for (const key of Object.keys(data)) {
      // chaves que já são membros (métodos, privados, [Transient]) nunca são sobrescritas
      if (!known.has(key) && key !== "__proto__" && !(key in instance)) instance[key] = data[key];
    }
  }
  return instance;
}

function parse(data: unknown): unknown {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch (cause) {
    const error = new JsonError(`(raiz): texto não é JSON válido: ${(cause as Error).message}`, "", "JSON", "String");
    (error as { cause?: unknown }).cause = cause;
    throw error;
  }
}

/* ---------- codificação ---------- */

function declaredMembers(type: any): Set<string> | undefined {
  let members = declared.get(type);
  if (!members) {
    try {
      declared.set(type, (members = new Set(Object.keys(new type()))));
    } catch {
      return undefined;
    }
  }
  return members;
}

function invalid(path: string, message: string, received: unknown): JsonError {
  return new JsonError(`${where(path)}: ${message}`, path, "JSON", kindOf(received));
}

function put(target: object, key: string, value: unknown): void {
  // `__proto__` como chave comum, sem trocar o protótipo
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function plain(value: any, open: Set<object>, path: string): any {
  if (value === null || value === undefined) return null;
  switch (typeof value) {
    case "string":
    case "boolean":
      return value;
    case "number":
      if (Number.isNaN(value)) return null;
      if (!Number.isFinite(value)) throw invalid(path, "Infinity não existe em JSON", value);
      return value;
    case "object":
      break;
    default:
      throw invalid(path, `${typeof value} não pode ser codificado`, value);
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Number || value instanceof String || value instanceof Boolean) return plain(value.valueOf(), open, path);
  if (open.has(value)) throw invalid(path, `referência circular em ${where(path)}`, value);
  open.add(value);
  let result: any;
  const proto = Object.getPrototypeOf(value);
  if (Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))) {
    result = Array.from(value as ArrayLike<unknown>, (item, i) => plain(item, open, `${path}[${i}]`));
  } else if (proto === null || Object.getPrototypeOf(proto) === null) {
    result = {};
    for (const key of Object.keys(value)) {
      if (value[key] !== undefined) put(result, key, plain(value[key], open, join(path, key)));
    }
  } else {
    result = instanceToObject(value, proto.constructor, open, path);
  }
  open.delete(value);
  return result;
}

function instanceToObject(value: any, type: any, open: Set<object>, path: string): object {
  const table = tableFor(type, path);
  const result: Record<string, unknown> = {};
  const used = new Set<string>();
  for (const [property, fieldType, , alias] of table.rows) {
    const name = alias ?? property;
    used.add(property);
    const item = value[property];
    if (item === undefined) continue;
    if (fieldType === "x" && item !== null) {
      throw invalid(join(path, name), "campo sem mapeamento JSON; marque-o com [Transient]", item);
    }
    put(result, name, plain(item, open, join(path, name)));
  }
  const members = table.dynamic ? declaredMembers(type) : undefined;
  if (members) {
    for (const key of Object.keys(value)) {
      if (used.has(key) || members.has(key) || value[key] === undefined || Object.prototype.hasOwnProperty.call(result, key)) continue;
      put(result, key, plain(value[key], open, join(path, key)));
    }
  }
  return result;
}

export class Json {
  /** Texto JSON ou objeto já interpretado → instância de `type`. */
  static decode<T>(data: any, type: JsonClass<T>, options?: JsonOptions): T {
    const ctx = context(options);
    const value = parse(data);
    if (!isObject(value)) {
      reject(ctx, mismatch("", type?.name ?? "Object", value));
      return null as T;
    }
    return build(ctx, type, value, "");
  }

  /** Como `decode`, para uma lista; a raiz que não é lista é erro nos dois modos. */
  static decodeList<T>(data: any, type: JsonClass<T>, options?: JsonOptions): T[] {
    const value = parse(data);
    if (!Array.isArray(value)) throw mismatch("", "Array", value);
    return list(context(options), () => type, value, "");
  }

  static encode(value: JsonBody): string {
    return JSON.stringify(Json.toObject(value));
  }

  /** O mesmo que `encode`, sem virar texto. */
  static toObject(value: JsonBody): any {
    return plain(value, new Set(), "");
  }

  /** Tabela de campos de uma classe escrita em TypeScript. */
  static register(type: Function, fields: Record<string, JsonField>): void {
    const rows = Object.entries(fields).map(([property, field]): JsonRow => {
      const spec = typeof field === "object" && !Array.isArray(field) ? field : { type: field };
      return [property, fieldType(spec.type), spec.required ? 1 : 0, spec.name];
    });
    __json(type, rows);
  }
}
