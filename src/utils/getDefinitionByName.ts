import { _findClass } from "./registerClass";

/** Como no AS3: lança ReferenceError se a classe não foi registrada com `registerClass`. */
export function getDefinitionByName(name: string): any {
  const cls = _findClass(name);
  if (!cls) throw new ReferenceError(`A variável ${name} não está definida.`);
  return cls;
}
