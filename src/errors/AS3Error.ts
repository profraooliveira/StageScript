/**
 * Erros do AS3. `Error`, `TypeError`, `RangeError` e `ReferenceError` são os nativos; este módulo
 * só lhes acrescenta `errorID` e `getStackTrace()` (não enumeráveis, sem substituir nada).
 */
import { registerClass } from "../utils/registerClass";

for (const [name, value] of [
  ["errorID", 0],
  ["getStackTrace", function (this: Error): string {
    return this.stack ?? String(this);
  }],
] as const) {
  if (!(name in Error.prototype)) Object.defineProperty(Error.prototype, name, { value, writable: true, configurable: true });
}

/** Base comum: `message` e `errorID` como no construtor `Error(message, id)` do AS3. */
export class AS3Error extends Error {
  errorID: number;

  constructor(message: unknown = "", id = 0) {
    super(String(message));
    this.errorID = id | 0;
  }

  getStackTrace(): string {
    return this.stack ?? String(this);
  }
}

/** @internal Define `name` (imune à minificação) e registra o nome qualificado. */
export function defineError(cls: Function & { prototype: AS3Error }, name: string, qualifiedName = name): void {
  Object.defineProperty(cls.prototype, "name", { value: name, writable: true, configurable: true });
  registerClass(qualifiedName, cls);
}
