/**
 * `stagescript.utils.Dictionary`. Chaves primitivas funcionam com colchetes; chaves que são objetos
 * são preservadas por identidade: o compilador reescreve `d[obj]` para `d[__key(obj)]`
 * (em TypeScript puro, escreva o `__key` à mão). Sem métodos, como no AS3: qualquer nome é chave.
 */
export class Dictionary {
  [key: string]: any;
  constructor(_weakKeys?: boolean) {}
}

const keyIds = new WeakMap<object, string>();
const keyObjects = new Map<string, WeakRef<object>>();
let nextKey = 0;
const KEY_PREFIX = "\u0000hsref:";

/** Converte a chave de um `Dictionary` em nome de propriedade. */
export function __key(key: any): any {
  if (key === null || (typeof key !== "object" && typeof key !== "function")) return key;
  let id = keyIds.get(key);
  if (id === undefined) {
    id = KEY_PREFIX + ++nextKey;
    keyIds.set(key, id);
    keyObjects.set(id, new WeakRef(key));
  }
  return id;
}

/** @internal Nome de propriedade → chave original (para `for in`). */
export function _keyObject(name: string): any {
  return name.startsWith(KEY_PREFIX) ? (keyObjects.get(name)?.deref() ?? name) : name;
}
