import { EventDispatcher } from "../events/EventDispatcher";

const PREFIX = "stagescript.so:";
const instances = new Map<string, SharedObject>();
const memory = new Map<string, string>();
let autoFlush = false;

function storage(): Storage | null {
  if (typeof document === "undefined") return null;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // armazenamento bloqueado pelo navegador
  }
}

/** Sobre localStorage (JSON), com fallback em memória. */
export class SharedObject extends EventDispatcher {
  data: Record<string, any> = {};
  private _key: string;

  private constructor(key: string) {
    super();
    this._key = key;
    const saved = storage()?.getItem(key) ?? memory.get(key);
    if (saved) {
      try {
        this.data = JSON.parse(saved);
      } catch {
        // conteúdo corrompido: começa vazio, como o Flash
      }
    }
  }

  static getLocal(name: string, localPath: string | null = null, _secure = false): SharedObject {
    if (!name || /[ ~%&\\;:"',<>?#]/.test(name)) throw new Error("Error #2134: nome de SharedObject inválido.");
    const key = `${PREFIX}${localPath ?? ""}/${name}`;
    let so = instances.get(key);
    if (!so) instances.set(key, (so = new SharedObject(key)));
    if (!autoFlush && typeof window !== "undefined" && typeof window.addEventListener === "function") {
      autoFlush = true;
      // O Flash grava automaticamente ao fechar.
      window.addEventListener("pagehide", () => {
        for (const item of instances.values()) {
          if (Object.keys(item.data).length === 0) continue;
          try {
            item.flush();
          } catch {
            // sem espaço: nada a fazer ao fechar
          }
        }
      });
    }
    return so;
  }

  get size(): number {
    return Object.keys(this.data).length === 0 ? 0 : new TextEncoder().encode(JSON.stringify(this.data)).length;
  }

  setProperty(propertyName: string, value: unknown = null): void {
    this.data[propertyName] = value;
  }

  flush(_minDiskSpace = 0): string {
    const json = JSON.stringify(this.data);
    const store = storage();
    if (store) store.setItem(this._key, json);
    else memory.set(this._key, json);
    return "flushed";
  }

  close(): void {
    this.flush();
    instances.delete(this._key);
  }

  clear(): void {
    this.data = {};
    storage()?.removeItem(this._key);
    memory.delete(this._key);
  }
}
