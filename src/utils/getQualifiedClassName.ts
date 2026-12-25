import { _findName } from "./registerClass";

/** "pacote::Classe" como no AS3; classes não registradas devolvem só o nome do construtor. */
export function getQualifiedClassName(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "void";
  if (typeof value === "number") return Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff ? "int" : "Number";

  const cls: any = typeof value === "function" ? value : (Object.getPrototypeOf(value)?.constructor ?? Object);
  const name = _findName(cls);
  if (name) return name.replace(/\.([^.]+)$/, "::$1");
  if (typeof value === "function" && !/^(class\b|function [A-Z])/.test(Function.prototype.toString.call(value))) return "Function";
  return cls.name || "Object";
}
