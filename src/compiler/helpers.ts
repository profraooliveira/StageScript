/**
 * Helpers de runtime usados pelo código gerado a partir de `.sts`.
 * Puros (sem DOM). O runtime deve reexportá-los: `export * from "./compiler/helpers"`.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { frameState } from "../html/frameLoop";
import { _findClass, _findName, registerClass } from "../utils/registerClass";
import { Dictionary, __key, _keyObject } from "../utils/Dictionary";
import { __json } from "../net/jsonTable";

export { Dictionary, __key, __json };

/** Cast `int(x)` do AS3. */
export const int = Object.assign((v?: any): number => Number(v) | 0, {
  MIN_VALUE: -2147483648,
  MAX_VALUE: 2147483647,
});

/** Cast `uint(x)` do AS3. */
export const uint = Object.assign((v?: any): number => Number(v) >>> 0, {
  MIN_VALUE: 0,
  MAX_VALUE: 4294967295,
});

export interface InterfaceRef {
  readonly name: string;
  readonly parents: readonly InterfaceRef[];
}

const implemented = new WeakMap<object, InterfaceRef[]>();
const interfaceRefs = new WeakSet<object>();

/** Classes e interfaces são valores do tipo `Class`. */
function isClassObject(value: any): boolean {
  if (typeof value !== "function") return interfaceRefs.has(value);
  if (_findName(value) || [Object, Array, String, Number, Boolean, Date, RegExp].includes(value)) return true;
  return value === Error || value.prototype instanceof Error || /^class\b/.test(Function.prototype.toString.call(value));
}

/** Cria o valor de runtime de uma `interface` AS3. */
export function __interface(name: string, parents: InterfaceRef[] = []): any {
  const ref = { name, parents };
  interfaceRefs.add(ref);
  return ref;
}

/** Registra as interfaces implementadas por uma classe. */
export function __implements(cls: any, interfaces: any[]): void {
  const list = implemented.get(cls.prototype) ?? [];
  implemented.set(cls.prototype, list.concat(interfaces.filter(Boolean)));
}

/** Registra uma classe/interface `.sts` pelo nome qualificado (`game.Hero`), no registro único do runtime. */
export function __registerClass(qualifiedName: string, definition: any): void {
  registerClass(qualifiedName, definition);
}

/**
 * `frameRate` do sts.config.json, gravado no código pelo `stsc` e pelo plugin Vite: vale no laço do DOM e
 * é o padrão do `run()` para esta document class (opção ou atributo da tag têm precedência).
 */
export function __frameRate(documentClass: any, frameRate: number): void {
  documentClass.stsFrameRate = frameRate;
  frameState.frameRate = frameRate;
}

/**
 * Instruções soltas de um roteiro (arquivo sem `package`): rodam uma vez, quando a instância entra
 * no palco.
 */
export function __script(target: any, body: () => unknown): void {
  const start = (): void => {
    target.removeEventListener("addedToStage", start);
    // um roteiro com `await` devolve a promessa: sem tratamento, o erro vai para o console
    body();
  };
  target.addEventListener("addedToStage", start);
}

/** Classe registrada com o nome qualificado (aceita também `game::Hero`), ou null. */
export function __getDefinitionByName(qualifiedName: string): any {
  return _findClass(qualifiedName) ?? null;
}

/**
 * Cria o campo declarado numa instância, depois do `super()`. Se a superclasse já o
 * atribuiu (método sobrescrito, ligação de instâncias nomeadas), o valor dela fica.
 */
export function __field(target: object, name: string, value: unknown): void {
  if (!Object.prototype.hasOwnProperty.call(target, name)) (target as any)[name] = value;
}

function extendsInterface(candidate: InterfaceRef, target: unknown): boolean {
  return candidate === target || candidate.parents.some((p) => extendsInterface(p, target));
}

/** Operador `is`. */
export function __is(value: any, type: any): boolean {
  if (value === null || value === undefined) return false;
  if (type === Class) return isClassObject(value);
  if (type === int) return typeof value === "number" && (value | 0) === value;
  if (type === uint) return typeof value === "number" && value >>> 0 === value;
  if (type === Number) return typeof value === "number" || value instanceof Number;
  if (type === String) return typeof value === "string" || value instanceof String;
  if (type === Boolean) return typeof value === "boolean" || value instanceof Boolean;
  if (type === Object) return true;
  if (type === Array) return Array.isArray(value);
  if (type === Function) return typeof value === "function";
  if (typeof type === "function") return value instanceof type;
  for (let p = Object.getPrototypeOf(Object(value)); p; p = Object.getPrototypeOf(p)) {
    if (implemented.get(p)?.some((i) => extendsInterface(i, type))) return true;
  }
  return false;
}

/** Operador `as`: o próprio valor ou null. */
export function __as(value: any, type: any): any {
  return __is(value, type) ? value : null;
}

/** Cast `Classe(x)`: null/undefined passam como null; tipo errado lança TypeError. */
export function __cast(type: any, value: any): any {
  if (value === null || value === undefined) return null;
  if (__is(value, type)) return value;
  throw new TypeError(`Type Coercion failed: cannot convert value to ${type?.name ?? "type"}.`);
}

const boundCache = new WeakMap<object, Map<Function, Function>>();

/** Método como valor: closure vinculada, sempre a mesma para (objeto, método). */
export function __bind(target: any, fn: any): any {
  if (typeof fn !== "function") return fn;
  let cache = boundCache.get(target);
  if (!cache) boundCache.set(target, (cache = new Map()));
  let bound = cache.get(fn);
  if (!bound) cache.set(fn, (bound = fn.bind(target)));
  return bound;
}

export function __bm(target: any, name: string): any {
  return __bind(target, target[name]);
}

/** Chaves para `for (k in obj)`. */
export function __keys(obj: any): any[] {
  const keys: any[] = [];
  if (obj === null || obj === undefined) return keys;
  for (const k in obj) {
    keys.push(_keyObject(k));
  }
  return keys;
}

/** Chaves numéricas, quando a variável do `for in` é int/uint/Number. */
export function __numkeys(obj: any): number[] {
  return __keys(obj).map(Number);
}

/** Valores para `for each`. */
export function __values(obj: any): any {
  if (obj === null || obj === undefined) return [];
  if (Array.isArray(obj)) return obj;
  if (typeof obj !== "string" && typeof obj[Symbol.iterator] === "function") return obj;
  const values: any[] = [];
  for (const k in obj) values.push(obj[k]);
  return values;
}

/** `new Vector.<T>(length, fixed)`; `fill` é o valor padrão de T. */
export function __vector(fill: any, length = 0, fixed = false): any[] {
  const vector = new Array(length >>> 0).fill(fill);
  if (fixed) __setFixed(vector, true);
  return vector;
}

/* ---------- API AS3 de Array/Vector ---------- */

/** presença = o array já tem os mutadores vigiados; valor = `fixed` */
const fixedState = new WeakMap<object, boolean>();

function assertResizable(array: any): void {
  if (fixedState.get(array)) throw new RangeError("Error #1126: Cannot change the length of a fixed Vector.");
}

/** `v.fixed` */
export function __fixed(array: any): any {
  return Array.isArray(array) ? fixedState.get(array) === true : array.fixed;
}

/** `v.fixed = x` */
export function __setFixed(array: any, fixed: boolean): boolean {
  if (!Array.isArray(array)) return ((array as any).fixed = fixed);
  if (!fixedState.has(array)) {
    for (const name of ["push", "pop", "shift", "unshift", "splice"] as const) {
      const native = Array.prototype[name] as (...args: any[]) => any;
      Object.defineProperty(array, name, {
        configurable: true,
        writable: true,
        value(this: any[], ...args: any[]) {
          // `splice` que não muda o tamanho é permitido
          const sameSize = name === "splice" && args.length - 2 === Math.min(Number(args[1]), this.length);
          if (!sameSize) assertResizable(this);
          return native.apply(this, args);
        },
      });
    }
  }
  fixedState.set(array, !!fixed);
  return fixed;
}

/** `v.length = n`: posições novas recebem o padrão do tipo. */
export function __setLength(array: any, length: number, fill?: unknown): number {
  if (!Array.isArray(array)) return ((array as any).length = length);
  assertResizable(array);
  const old = array.length;
  array.length = length >>> 0;
  if (fill !== undefined && array.length > old) array.fill(fill, old);
  return length;
}

/** `removeAt(i)`; índice negativo conta a partir do fim. */
export function __removeAt(target: any, ...args: any[]): any {
  if (!Array.isArray(target)) return target.removeAt(...args);
  return target.splice(args[0] | 0, 1)[0];
}

/** `insertAt(i, elemento)` */
export function __insertAt(target: any, ...args: any[]): any {
  if (!Array.isArray(target)) return target.insertAt(...args);
  target.splice(args[0] | 0, 0, args[1]);
}

const CASEINSENSITIVE = 1;
const DESCENDING = 2;
const UNIQUESORT = 4;
const RETURNINDEXEDARRAY = 8;
const NUMERIC = 16;

type Compare = (a: any, b: any) => number;

function comparator(options: number): Compare {
  const sign = options & DESCENDING ? -1 : 1;
  if (options & NUMERIC) return (a, b) => sign * (Number(a) - Number(b) || 0);
  return (a, b) => {
    let x = String(a);
    let y = String(b);
    if (options & CASEINSENSITIVE) {
      x = x.toLowerCase();
      y = y.toLowerCase();
    }
    return x < y ? -sign : x > y ? sign : 0;
  };
}

/** Ordena no lugar (ou devolve os índices); `UNIQUESORT` devolve 0 se houver iguais. */
function sortBy(array: any[], compare: Compare, options: number): any {
  const indices = array.map((_, i) => i).sort((i, j) => compare(array[i], array[j]));
  if (options & UNIQUESORT && indices.some((i, n) => n > 0 && compare(array[indices[n - 1]!], array[i]) === 0)) return 0;
  if (options & RETURNINDEXEDARRAY) return indices;
  const sorted = indices.map((i) => array[i]);
  for (let i = 0; i < sorted.length; i++) array[i] = sorted[i];
  return array;
}

/** `sort()`, `sort(opções)`, `sort(comparador, opções)` */
export function __sort(target: any, ...args: any[]): any {
  if (!Array.isArray(target)) return target.sort(...args);
  const [first, second] = args;
  if (typeof first === "function") {
    const options = second | 0;
    const sign = options & DESCENDING ? -1 : 1;
    return sortBy(target, (a, b) => sign * first(a, b), options);
  }
  if (first === undefined) return target.sort();
  return sortBy(target, comparator(first | 0), first | 0);
}

/** `sortOn(campo | campos, opções | opções por campo)` */
export function __sortOn(target: any, ...args: any[]): any {
  if (!Array.isArray(target)) return target.sortOn(...args);
  const fields: string[] = [].concat(args[0]);
  const list: number[] = fields.map((_, i) => (Array.isArray(args[1]) ? args[1][i] : args[1]) | 0);
  const compares = list.map(comparator);
  const compare: Compare = (a, b) => {
    for (let i = 0; i < fields.length; i++) {
      const result = compares[i]!(a[fields[i]!], b[fields[i]!]);
      if (result) return result;
    }
    return 0;
  };
  return sortBy(target, compare, list[0]! & (UNIQUESORT | RETURNINDEXEDARRAY));
}

/* ---------- acesso dinâmico (`*`/`Object`) ---------- */

/** `d[obj]` quando `d` é `*`/`Object`: só `Dictionary` preserva a chave-objeto. */
export function __dkey(target: unknown, key: unknown): any {
  return target instanceof Dictionary ? __key(key) : key;
}

/** `obj.metodo` usado como valor quando `obj` é `*`/`Object`: vincula métodos de classe. */
export function __am(target: any, name: string): any {
  const value = target[name];
  if (typeof value !== "function" || name === "constructor" || Object.prototype.hasOwnProperty.call(target, name)) return value;
  if (typeof target !== "object" || (Object.prototype as any)[name] === value) return value;
  // classe guardada num membro herdado: vincular perderia os estáticos
  if (value.prototype && Object.getOwnPropertyNames(value.prototype).length > 1) return value;
  return __bind(target, value);
}

/** Nome do membro privado renomeado, quando o alvo `*`/`Object` o tem. */
export function __pk(target: any, renamed: string, name: string): string {
  return target !== null && typeof target === "object" && renamed in target ? renamed : name;
}

/** `new Error(mensagem, id)` sobre os erros nativos. */
export function __errorId<T>(error: T, id: number): T {
  return Object.defineProperty(error, "errorID", { value: id | 0, writable: true, configurable: true });
}

/** `x is Class` */
export const Class: any = __interface("Class");

/** Conversão `Vector.<T>(x)`. */
export function __toVector(value: any): any[] {
  return Array.from(value);
}

export function trace(...args: any[]): void {
  console.log(args.map((a) => String(a)).join(" "));
}

/** Nomes que o código gerado pode importar do runtime. */
export const HELPER_NAMES = [
  "int",
  "uint",
  "__interface",
  "__implements",
  "__registerClass",
  "__frameRate",
  "__getDefinitionByName",
  "__field",
  "__script",
  "__json",
  "__is",
  "__as",
  "__cast",
  "__bind",
  "__bm",
  "Dictionary",
  "__key",
  "__keys",
  "__numkeys",
  "__values",
  "__vector",
  "__toVector",
  "__fixed",
  "__setFixed",
  "__setLength",
  "__removeAt",
  "__insertAt",
  "__sort",
  "__sortOn",
  "__dkey",
  "__am",
  "__pk",
  "__errorId",
  "Class",
  "trace",
] as const;
