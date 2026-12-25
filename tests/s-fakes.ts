import { Context3D } from "../src/display3D/Context3D";

/** GL falso: constantes viram números; chamadas são gravadas. */
export function fakeGL() {
  const calls: [string, ...unknown[]][] = [];
  const returns: Record<string, (...a: any[]) => unknown> = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (_p, name) => name,
    getExtension: () => null,
    getParameter: () => "fake",
  };
  const constants = new Map<string, number>();
  let next = 1000;
  const canvas = { width: 300, height: 150 };
  const gl = new Proxy({} as any, {
    get(target, prop: string) {
      if (prop === "canvas") return canvas;
      if (/^[A-Z0-9_]+$/.test(prop)) {
        if (!constants.has(prop)) constants.set(prop, prop.endsWith("_BIT") ? 1 << constants.size : next++);
        return constants.get(prop);
      }
      return (target[prop] ??= (...args: unknown[]) => {
        calls.push([prop, ...args.map((a) => (a instanceof Float32Array ? a.slice() : a))]);
        if (returns[prop]) return returns[prop]!(...args);
        return prop.startsWith("create") ? { kind: prop } : undefined;
      });
    },
  }) as WebGLRenderingContext;
  const of = (name: string) => calls.filter((c) => c[0] === name).map((c) => c.slice(1));
  return { gl, calls, of };
}

export function fakeContext() {
  const fake = fakeGL();
  const context = new Context3D(fake.gl);
  context.configureBackBuffer(800, 600, 2, true);
  return { ...fake, context };
}
