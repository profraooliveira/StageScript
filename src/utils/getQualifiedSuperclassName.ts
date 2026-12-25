import { getQualifiedClassName } from "./getQualifiedClassName";

/** Nome da superclasse ("pacote::Classe"); null para `Object` e valores sem classe. */
export function getQualifiedSuperclassName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const prototype = typeof value === "function" ? value.prototype : Object.getPrototypeOf(value);
  const parent = prototype && Object.getPrototypeOf(prototype);
  return parent ? getQualifiedClassName(parent.constructor) : null;
}
