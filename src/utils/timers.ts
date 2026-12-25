/**
 * `stagescript.utils.setTimeout`/`setInterval`: assinatura do AS3 (argumentos extras) e identificador
 * sempre numérico (no Node o nativo devolve um objeto, que não cabe num `uint`).
 */
const handles = new Map<number, any>();
let nextId = 0;

export function setTimeout(closure: (...args: any[]) => any, delay: number, ...args: any[]): number {
  const id = ++nextId;
  handles.set(
    id,
    globalThis.setTimeout(() => {
      handles.delete(id);
      closure(...args);
    }, delay),
  );
  return id;
}

export function setInterval(closure: (...args: any[]) => any, delay: number, ...args: any[]): number {
  const id = ++nextId;
  handles.set(id, globalThis.setInterval(() => closure(...args), delay));
  return id;
}

export function clearTimeout(id: number): void {
  globalThis.clearTimeout(handles.get(id));
  handles.delete(id);
}

export function clearInterval(id: number): void {
  globalThis.clearInterval(handles.get(id));
  handles.delete(id);
}
