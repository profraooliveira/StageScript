import { describe, expect, it } from "vitest";
import { Context3D } from "../src/display3D/Context3D";
import { Context3DBlendFactor } from "../src/display3D/Context3DBlendFactor";
import { Context3DClearMask } from "../src/display3D/Context3DClearMask";
import { Context3DCompareMode } from "../src/display3D/Context3DCompareMode";
import { Context3DProgramType } from "../src/display3D/Context3DProgramType";
import { Context3DTextureFormat } from "../src/display3D/Context3DTextureFormat";
import { Context3DTriangleFace } from "../src/display3D/Context3DTriangleFace";
import { Context3DVertexBufferFormat } from "../src/display3D/Context3DVertexBufferFormat";
import { Matrix3D } from "../src/geom/Matrix3D";
import { Rectangle } from "../src/geom/Rectangle";
import { AGALMiniAssembler } from "../src/utils3D/AGALMiniAssembler";

/** GL falso: constantes viram o próprio nome; chamadas são gravadas. */
function fakeGL() {
  const calls: [string, ...unknown[]][] = [];
  const returns: Record<string, (...a: any[]) => unknown> = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (_p, name) => name,
    getExtension: () => null,
    getParameter: () => "fake",
    getError: () => "NO_ERROR",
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
        calls.push([prop, ...args]);
        if (returns[prop]) return returns[prop]!(...args);
        return prop.startsWith("create") ? { kind: prop } : undefined;
      });
    },
  }) as WebGLRenderingContext;
  const of = (name: string) => calls.filter((c) => c[0] === name).map((c) => c.slice(1));
  const last = (name: string) => of(name).at(-1);
  return { gl, calls, of, last, canvas };
}

function setup() {
  const fake = fakeGL();
  const context = new Context3D(fake.gl);
  context.configureBackBuffer(800, 600, 2, true);
  return { ...fake, context };
}

function program(context: Context3D, vertex: string, fragment: string) {
  const p = context.createProgram();
  p.upload(AGALMiniAssembler.assemble("vertex", vertex), AGALMiniAssembler.assemble("fragment", fragment));
  return p;
}

describe("Context3D", () => {
  it("configura o back buffer e limpa ignorando scissor e máscaras", () => {
    const { context, canvas, last, of, gl } = setup();
    expect([canvas.width, canvas.height]).toEqual([800, 600]);
    expect(last("viewport")).toEqual([0, 0, 800, 600]);
    context.setScissorRectangle(new Rectangle(10, 20, 100, 50));
    expect(last("scissor")).toEqual([10, 530, 100, 50]);
    context.setColorMask(true, false, true, false);
    context.clear(1, 0, 0, 1, 1, 0, Context3DClearMask.COLOR);
    expect(last("clear")).toEqual([gl.COLOR_BUFFER_BIT]);
    expect(last("colorMask")).toEqual([true, false, true, false]);
    expect(of("disable")).toContainEqual([gl.SCISSOR_TEST]);
    expect(last("enable")).toEqual([gl.SCISSOR_TEST]);
  });

  it("envia buffers e liga atributos", () => {
    const { context, last, gl } = setup();
    const vb = context.createVertexBuffer(3, 6);
    vb.uploadFromVector([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 1, 2);
    const [, offset, data] = last("bufferSubData")!;
    expect(offset).toBe(24);
    expect(data).toBeInstanceOf(Float32Array);
    context.setVertexBufferAt(1, vb, 3, Context3DVertexBufferFormat.FLOAT_3);
    expect(last("vertexAttribPointer")).toEqual([1, 3, gl.FLOAT, false, 24, 12]);
    context.setVertexBufferAt(0, vb, 0, Context3DVertexBufferFormat.BYTES_4);
    expect(last("vertexAttribPointer")).toEqual([0, 4, gl.UNSIGNED_BYTE, true, 24, 0]);
    context.setVertexBufferAt(1, null);
    expect(last("disableVertexAttribArray")).toEqual([1]);
    expect(() => context.setVertexBufferAt(0, vb, 4, "float3")).toThrow(RangeError);
    expect(() => vb.uploadFromVector([], 3, 1)).toThrow(RangeError);
  });

  it("programa, constantes (matriz transposta) e drawTriangles", () => {
    const { context, last, gl } = setup();
    const p = program(context, "m44 op, va0, vc0\nmov v0, va1", "mul oc, v0, fc0");
    context.setProgram(p);
    const m = new Matrix3D(Array.from({ length: 16 }, (_, i) => i + 1));
    context.setProgramConstantsFromMatrix(Context3DProgramType.VERTEX, 0, m, true);
    context.setProgramConstantsFromVector(Context3DProgramType.FRAGMENT, 0, [0.5, 0.5, 0.5, 1]);
    const ib = context.createIndexBuffer(6);
    ib.uploadFromVector([0, 1, 2, 2, 3, 0], 0, 6);
    context.drawTriangles(ib);
    const vc = last("uniform4fv")!;
    const all = [...(vc[1] as Float32Array)];
    expect(all).toEqual([0.5, 0.5, 0.5, 1]); // último envio: fc
    expect(last("uniform1f")).toEqual(["sts_yflip", 1]);
    expect(last("drawElements")).toEqual([gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0]);
    context.drawTriangles(ib, 3, 1);
    expect(last("drawElements")).toEqual([gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 6]);
    expect(() => context.drawTriangles(ib, 3, 2)).toThrow(RangeError);
  });

  it("layout dos registradores da matriz", () => {
    const { context, of } = setup();
    context.setProgram(program(context, "m44 op, va0, vc0", "mov oc, fc0"));
    const m = new Matrix3D(Array.from({ length: 16 }, (_, i) => i + 1));
    const ib = context.createIndexBuffer(3);
    const vcSent = () => [...(of("uniform4fv").filter((c) => c[0] === "vc").at(-1)![1] as Float32Array)];
    context.setProgramConstantsFromMatrix("vertex", 0, m, true);
    context.drawTriangles(ib);
    expect(vcSent().slice(0, 4)).toEqual([1, 5, 9, 13]);
    context.setProgramConstantsFromMatrix("vertex", 0, m, false);
    context.drawTriangles(ib);
    expect(vcSent().slice(0, 4)).toEqual([1, 2, 3, 4]);
  });

  it("texturas: upload, flags do tex, setSamplerStateAt e erros", () => {
    const { context, last, of, gl } = setup();
    context.setProgram(program(context, "mov op, va0\nmov v0, va1", "tex ft0, v0, fs0 <2d,linear,repeat>\nmov oc, ft0"));
    const ib = context.createIndexBuffer(3);
    expect(() => context.drawTriangles(ib)).toThrow(/textura/);
    expect(() => context.createTexture(100, 64, Context3DTextureFormat.BGRA, false)).toThrow(/potência/);
    const texture = context.createTexture(2, 2, Context3DTextureFormat.BGRA, false);
    texture.uploadFromBitmapData({ width: 2, height: 2, pixels: new Uint8Array(16).fill(7) });
    expect((last("texImage2D")![8] as Uint8Array)[0]).toBe(7);
    const source = { kind: "canvas" };
    texture.uploadFromBitmapData({ _source: source });
    expect(last("texImage2D")!.at(-1)).toBe(source);
    texture.uploadFromByteArray(new Uint8Array([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 0);
    expect([...(last("texImage2D")![8] as Uint8Array)].slice(0, 4)).toEqual([3, 2, 1, 4]);
    context.setTextureAt(0, texture);
    context.drawTriangles(ib);
    expect(of("texParameteri")).toContainEqual([gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT]);
    expect(of("texParameteri")).toContainEqual([gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR]);
    expect(last("uniform1i")).toEqual(["fs0", 0]);
    context.setSamplerStateAt(0, "clamp", "nearest", "mipnone");
    context.drawTriangles(ib);
    expect(of("texParameteri").at(-1)).toEqual([gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]);
    const cube = context.createCubeTexture(2, "bgra", false);
    cube.uploadFromBitmapData({ _source: source }, 3);
    expect(last("texImage2D")![0]).toBe((gl.TEXTURE_CUBE_MAP_POSITIVE_X as number) + 3);
    context.setTextureAt(0, cube);
    expect(() => context.drawTriangles(ib)).toThrow(/difere/);
  });

  it("estados: culling, profundidade, blend e render para textura", () => {
    const { context, last, of, gl } = setup();
    context.setCulling(Context3DTriangleFace.BACK);
    expect(last("frontFace")).toEqual([gl.CW]);
    expect(last("cullFace")).toEqual([gl.BACK]);
    context.setDepthTest(false, Context3DCompareMode.LESS_EQUAL);
    expect(last("depthMask")).toEqual([false]);
    expect(last("depthFunc")).toEqual([gl.LEQUAL]);
    context.setBlendFactors(Context3DBlendFactor.SOURCE_ALPHA, Context3DBlendFactor.ONE_MINUS_SOURCE_ALPHA);
    expect(last("blendFunc")).toEqual([gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA]);
    expect(of("enable")).toContainEqual([gl.BLEND]);
    context.setBlendFactors("one", "zero");
    expect(last("disable")).toEqual([gl.BLEND]);

    const target = context.createTexture(64, 64, "bgra", true);
    context.setRenderToTexture(target, true);
    expect(last("viewport")).toEqual([0, 0, 64, 64]);
    expect(last("frontFace")).toEqual([gl.CCW]);
    context.setProgram(program(context, "mov op, va0", "mov oc, fc0"));
    context.drawTriangles(context.createIndexBuffer(3));
    expect(last("uniform1f")).toEqual(["sts_yflip", -1]);
    context.setRenderToBackBuffer();
    expect(last("bindFramebuffer")).toEqual([gl.FRAMEBUFFER, null]);
    expect(last("frontFace")).toEqual([gl.CW]);
  });

  it("uploadGLSL e dispose", () => {
    const { context, of, last } = setup();
    const p = context.createProgram();
    p.uploadGLSL("uniform vec4 vc[2]; void main() { gl_Position = vc[1]; }", "uniform sampler2D fs1; void main() {}");
    expect(of("shaderSource")[0]![1]).toContain("gl_Position.y *= sts_yflip");
    context.createVertexBuffer(3, 3);
    let recreate: boolean | undefined;
    context._onDispose = (r) => (recreate = r);
    context.dispose();
    expect(last("deleteBuffer")).toBeDefined();
    expect(last("deleteProgram")).toBeDefined();
    expect(recreate).toBe(true);
    expect(context.driverInfo).toBe("Disposed");
    expect(() => context.clear()).toThrow(/descartado/);
  });
});
