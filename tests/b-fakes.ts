export interface Call {
  name: string;
  args: unknown[];
}

/** Contexto 2D falso: grava chamadas de método e atribuições ("set:prop"). */
export function fakeContext() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const gradient = { addColorStop: (...args: unknown[]) => calls.push({ name: "addColorStop", args }) };
  const ctx = new Proxy(state, {
    get(_, name: string) {
      if (name in state) return state[name];
      if (name === "getTransform") return undefined;
      return (...args: unknown[]) => {
        calls.push({ name, args });
        return name.startsWith("create") ? gradient : undefined;
      };
    },
    set(_, name: string, value) {
      state[name] = value;
      calls.push({ name: `set:${name}`, args: [value] });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    calls,
    names: () => calls.map((c) => c.name),
    of: (name: string) => calls.filter((c) => c.name === name).map((c) => c.args),
  };
}

/** Canvas falso com EventTarget, para testar viewport e entrada pelo DOM. */
export function fakeCanvas(width: number, height: number, cssWidth = width, cssHeight = height) {
  const target = new EventTarget();
  const context = fakeContext();
  const canvas = Object.assign(target, {
    width,
    height,
    clientWidth: cssWidth,
    clientHeight: cssHeight,
    style: {} as Record<string, string>,
    parentElement: null,
    getContext: () => context.ctx,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: canvas.clientWidth, height: canvas.clientHeight }),
  });
  return { canvas: canvas as unknown as HTMLCanvasElement & { clientWidth: number; clientHeight: number }, context };
}
