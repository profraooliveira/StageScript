/** Registro de classes por nome qualificado ("game.Hero"), usado por `sts-class` e reflexão. */
const byName = new Map<string, Function>();
const byClass = new WeakMap<object, string>();

/** @internal Aceita "a.b.C" e "a.b::C". */
export function _normalizeName(name: string): string {
  return name.replace("::", ".");
}

export function registerClass(qualifiedName: string, cls: Function): void {
  const name = _normalizeName(qualifiedName);
  byName.set(name, cls);
  byClass.set(cls, name);
}

/** @internal */
export function _findClass(qualifiedName: string): Function | undefined {
  return byName.get(_normalizeName(qualifiedName));
}

/** @internal */
export function _findName(cls: Function): string | undefined {
  return byClass.get(cls);
}
