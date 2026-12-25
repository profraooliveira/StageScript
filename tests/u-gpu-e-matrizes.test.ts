import { describe, expect, it } from "vitest";
import { Context3D } from "../src/display3D/Context3D";
import { Orientation3D } from "../src/geom/Orientation3D";
import { Matrix3D } from "../src/geom/Matrix3D";
import { Vector3D } from "../src/geom/Vector3D";

/** GL falso mínimo: grava as chamadas; constantes viram números estáveis. */
function contexto() {
  const chamadas: unknown[][] = [];
  const constantes = new Map<string, number>();
  const gl = new Proxy({} as any, {
    get(alvo, nome: string) {
      if (nome === "canvas") return { width: 1, height: 1 };
      if (/^[A-Z0-9_]+$/.test(nome)) {
        if (!constantes.has(nome)) constantes.set(nome, 1000 + constantes.size * 10);
        return constantes.get(nome);
      }
      return (alvo[nome] ??= (...args: unknown[]) => {
        chamadas.push([nome, ...args]);
        if (nome === "getExtension") return null;
        return nome.startsWith("create") ? { nome } : "ok";
      });
    },
  });
  const de = (nome: string) => chamadas.filter((c) => c[0] === nome).map((c) => c.slice(1));
  return { context: new Context3D(gl), gl, de };
}

describe("buffers de vértices e de índices", () => {
  it("índices: valida o intervalo e a quantidade, e envia na posição certa", () => {
    const { context, de } = contexto();
    const buffer = context.createIndexBuffer(4, "dynamicDraw");
    expect(() => buffer.uploadFromVector([0, 1], 3, 2)).toThrow(RangeError);
    expect(() => buffer.uploadFromVector([0, 1], -1, 1)).toThrow(RangeError);
    expect(() => buffer.uploadFromVector([0], 0, 2)).toThrow("Dados insuficientes");
    buffer.uploadFromVector([7, 8, 9], 2, 2);
    const [, posicao, dados] = de("bufferSubData")[0]!;
    expect([posicao, Array.from(dados as Uint16Array)]).toEqual([4, [7, 8]]);
    buffer.uploadFromByteArray(Uint8Array.of(9, 9, 1, 0, 2, 0).subarray(2), 0, 0, 2);
    expect(Array.from(de("bufferSubData")[1]![2] as Uint8Array)).toEqual([1, 0, 2, 0]);
  });

  it("vértices: mesmo contrato, contado em vértices", () => {
    const { context, de } = contexto();
    const buffer = context.createVertexBuffer(2, 3);
    expect(() => buffer.uploadFromVector([1, 2, 3], 1, 2)).toThrow(RangeError);
    expect(() => buffer.uploadFromVector([1, 2], 0, 1)).toThrow("Dados insuficientes");
    buffer.uploadFromVector([1, 2, 3], 1, 1);
    const [, posicao, dados] = de("bufferSubData")[0]!;
    expect([posicao, Array.from(dados as Float32Array)]).toEqual([12, [1, 2, 3]]);
    buffer.uploadFromByteArray(new Float32Array([5, 6, 7]).buffer, 0, 0, 1);
    expect((de("bufferSubData")[1]![2] as Uint8Array).length).toBe(12);
  });

  it("descartado, o buffer recusa envios e um segundo dispose não faz nada", () => {
    const { context, de } = contexto();
    for (const buffer of [context.createIndexBuffer(3), context.createVertexBuffer(3, 1)]) {
      buffer.dispose();
      buffer.dispose();
      expect(() => buffer.uploadFromVector([1], 0, 1)).toThrow("já foi descartado");
    }
    expect(de("deleteBuffer")).toHaveLength(2);
  });
});

describe("texturas: validação dos envios", () => {
  it("tamanho, fonte e miplevel errados são erros", () => {
    const { context } = contexto();
    const textura = context.createTexture(4, 4, "bgra", false);
    expect(() => textura.uploadFromBitmapData({ width: 2, height: 4, pixels: [] })).toThrow("não corresponde");
    expect(() => textura.uploadFromBitmapData({})).toThrow("Fonte de textura inválida");
    expect(() => textura.uploadFromBitmapData({ width: 4, height: 4, pixels: [1] })).toThrow("Pixels RGBA insuficientes");
    expect(() => textura.uploadFromByteArray(new Uint8Array(64), 0, 3)).toThrow(RangeError);
    textura.dispose();
    expect(() => textura.uploadFromByteArray(new Uint8Array(64), 0)).toThrow("já foi descartada");
  });

  it("bytes BGRA são enviados como RGBA", () => {
    const { context, de } = contexto();
    context.createTexture(1, 1, "bgra", false).uploadFromByteArray(Uint8Array.of(1, 2, 3, 4), 0);
    expect(Array.from(de("texImage2D").at(-1)!.at(-1) as Uint8Array)).toEqual([3, 2, 1, 4]);
  });

  it("textura cúbica aceita as faces 0 a 5", () => {
    const { context, gl, de } = contexto();
    const cubo = context.createCubeTexture(1, "bgra", false);
    for (const lado of [-1, 6, 1.5]) expect(() => cubo.uploadFromByteArray(new Uint8Array(4), 0, lado)).toThrow(RangeError);
    cubo.uploadFromBitmapData({ width: 1, height: 1, data: [1, 2, 3, 4] }, 5);
    expect(de("texImage2D").at(-1)![0]).toBe(gl.TEXTURE_CUBE_MAP_POSITIVE_X + 5);
  });
});

describe("Matrix3D: decomposição e raw data", () => {
  const perto = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
  const girada = (graus: number, eixo: Vector3D) => {
    const m = new Matrix3D();
    m.appendScale(2, 3, 4);
    m.appendRotation(graus, eixo);
    m.appendTranslation(1, 2, 3);
    return m;
  };

  it.each([
    ["x", Vector3D.X_AXIS],
    ["y", Vector3D.Y_AXIS],
    ["z", Vector3D.Z_AXIS],
    ["oblíquo", new Vector3D(1, 1, 1)],
  ])("decompose e recompose voltam à mesma matriz (giro de 170° no eixo %s)", (_nome, eixo) => {
    for (const estilo of [Orientation3D.EULER_ANGLES, Orientation3D.QUATERNION, Orientation3D.AXIS_ANGLE]) {
      const original = girada(170, eixo);
      const volta = new Matrix3D();
      expect(volta.recompose(original.decompose(estilo), estilo)).toBe(true);
      perto(volta.rawData, original.rawData);
    }
  });

  it("escala negativa é preservada e recompose recusa escala zero", () => {
    const m = new Matrix3D();
    m.appendScale(1, 1, -1);
    expect(m.decompose()[2]!.z).toBe(-1);
    const zero = new Vector3D();
    expect(new Matrix3D().recompose([zero, zero, zero])).toBe(false);
    expect(new Matrix3D().decompose(Orientation3D.AXIS_ANGLE)[1]!.w).toBe(0);
  });

  it("copyRawData valida o tamanho e sabe transpor", () => {
    const m = new Matrix3D();
    expect(() => m.copyRawDataFrom([1, 2, 3])).toThrow(RangeError);
    const dados = Array.from({ length: 16 }, (_, i) => i);
    m.copyRawDataFrom([99, ...dados], 1, true);
    const fora: number[] = [];
    m.copyRawDataTo(fora, 0, true);
    expect(fora).toEqual(dados);
    expect(m.rawData.slice(0, 4)).toEqual([0, 4, 8, 12]);
  });

  it("colunas e linhas fora de 0..3 são RangeError", () => {
    const m = new Matrix3D();
    const v = new Vector3D();
    for (const op of ["copyColumnFrom", "copyColumnTo", "copyRowFrom", "copyRowTo"] as const) {
      expect(() => m[op](4, v)).toThrow(RangeError);
      expect(() => m[op](-1, v)).toThrow(RangeError);
    }
  });

  it("pointAt para a própria posição não muda nada; alvo alinhado ao 'para cima' não vira NaN", () => {
    const m = new Matrix3D();
    m.appendTranslation(1, 2, 3);
    const antes = m.rawData;
    m.pointAt(new Vector3D(1, 2, 3));
    expect(m.rawData).toEqual(antes);
    m.pointAt(new Vector3D(1, 2, -10));
    expect(m.rawData.every(Number.isFinite)).toBe(true);
    expect(m.rawData).not.toEqual(antes);
  });
});
