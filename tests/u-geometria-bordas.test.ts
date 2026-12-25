import { describe, expect, it } from "vitest";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import { ColorTransform } from "../src/geom/ColorTransform";
import { Matrix } from "../src/geom/Matrix";
import { Matrix3D } from "../src/geom/Matrix3D";
import { PerspectiveProjection } from "../src/geom/PerspectiveProjection";
import { Point } from "../src/geom/Point";
import { Rectangle } from "../src/geom/Rectangle";
import { Utils3D } from "../src/geom/Utils3D";
import { Vector3D } from "../src/geom/Vector3D";

const xy = (p: Point) => [p.x, p.y];
const xyz = (v: Vector3D) => [v.x, v.y, v.z];
const ret = (r: Rectangle) => [r.x, r.y, r.width, r.height];

describe("Point: operações", () => {
  it("somar, subtrair e clonar não alteram o ponto original", () => {
    const p = new Point(3, 4);
    expect(xy(p.add(new Point(1, 1)))).toEqual([4, 5]);
    expect(xy(p.subtract(new Point(1, 1)))).toEqual([2, 3]);
    const c = p.clone();
    c.offset(10, 20);
    expect(xy(c)).toEqual([13, 24]);
    expect(xy(p)).toEqual([3, 4]);
    expect(p.length).toBe(5);
  });

  it("setTo, copyFrom, equals e polar", () => {
    const p = new Point();
    p.setTo(1, 2);
    const q = new Point();
    q.copyFrom(p);
    expect(q.equals(p)).toBe(true);
    expect(q.equals(new Point(1, 3))).toBe(false);
    const polar = Point.polar(2, Math.PI / 2);
    expect(polar.x).toBeCloseTo(0, 10);
    expect(polar.y).toBeCloseTo(2, 10);
  });

  it("normalizar o vetor nulo não produz NaN", () => {
    const p = new Point(0, 0);
    p.normalize(5);
    expect(xy(p)).toEqual([0, 0]);
  });
});

describe("Rectangle: bordas", () => {
  it("left e top movem a borda sem mover a oposta", () => {
    const r = new Rectangle(10, 10, 20, 20);
    r.left = 5;
    r.top = 15;
    expect([r.right, r.bottom]).toEqual([30, 30]);
    expect(ret(r)).toEqual([5, 15, 25, 15]);
    r.right = 8;
    r.bottom = 16;
    expect(ret(r)).toEqual([5, 15, 3, 1]);
  });

  it("topLeft, bottomRight e size leem e escrevem como pares de pontos", () => {
    const r = new Rectangle(0, 0, 10, 10);
    r.topLeft = new Point(2, 3);
    r.bottomRight = new Point(20, 30);
    expect(ret(r)).toEqual([2, 3, 18, 27]);
    expect(xy(r.topLeft)).toEqual([2, 3]);
    expect(xy(r.bottomRight)).toEqual([20, 30]);
    r.size = new Point(4, 5);
    expect(xy(r.size)).toEqual([4, 5]);
    expect(ret(r)).toEqual([2, 3, 4, 5]);
  });

  it("inflate, offset e suas variantes com ponto", () => {
    const r = new Rectangle(10, 10, 10, 10);
    r.inflate(1, 2);
    expect(ret(r)).toEqual([9, 8, 12, 14]);
    r.inflatePoint(new Point(1, 1));
    r.offset(2, 2);
    r.offsetPoint(new Point(-2, -2));
    expect(ret(r)).toEqual([8, 7, 14, 16]);
  });

  it("contém ponto pela borda inicial e não pela final; setEmpty zera", () => {
    const r = new Rectangle(0, 0, 10, 10);
    expect(r.containsPoint(new Point(0, 0))).toBe(true);
    expect(r.containsPoint(new Point(10, 5))).toBe(false);
    const c = new Rectangle();
    c.copyFrom(r);
    c.setEmpty();
    expect(c.isEmpty()).toBe(true);
    expect(ret(r)).toEqual([0, 0, 10, 10]);
  });

  it("um retângulo vazio só está contido se ficar estritamente dentro", () => {
    const r = new Rectangle(0, 0, 10, 10);
    expect(r.containsRect(new Rectangle(5, 5, 0, 0))).toBe(true);
    expect(r.containsRect(new Rectangle(0, 0, 0, 0))).toBe(false);
  });

  it("união com um vazio devolve o outro; sem sobreposição a interseção é vazia", () => {
    const r = new Rectangle(1, 1, 2, 2);
    expect(ret(r.union(new Rectangle()))).toEqual([1, 1, 2, 2]);
    expect(ret(r.intersection(new Rectangle(50, 50, 2, 2)))).toEqual([0, 0, 0, 0]);
  });
});

describe("Matrix: bordas", () => {
  it("inverter matriz singular zera a parte linear e nega a translação", () => {
    const m = new Matrix(2, 4, 1, 2, 7, 9);
    m.invert();
    expect([m.a, m.b, m.c, m.d, m.tx, m.ty]).toEqual([0, 0, 0, 0, -7, -9]);
  });

  it("deltaTransformPoint ignora a translação; clone e identity são independentes", () => {
    const m = new Matrix(2, 0, 0, 3, 100, 100);
    expect(xy(m.deltaTransformPoint(new Point(1, 1)))).toEqual([2, 3]);
    const c = m.clone();
    c.identity();
    expect(String(c)).toBe("(a=1, b=0, c=0, d=1, tx=0, ty=0)");
    expect(m.tx).toBe(100);
    c.copyFrom(m);
    expect(String(c)).toBe(String(m));
  });

  it("createBox escala e depois translada; createGradientBox centraliza no retângulo", () => {
    const box = new Matrix(9, 9, 9, 9, 9, 9);
    box.createBox(2, 3, 0, 10, 20);
    expect(xy(box.transformPoint(new Point(1, 1)))).toEqual([12, 23]);
    const g = new Matrix();
    g.createGradientBox(1638.4, 3276.8, 0, 10, 20);
    expect([g.a, g.d]).toEqual([1, 2]);
    expect([g.tx, g.ty]).toEqual([10 + 819.2, 20 + 1638.4]);
  });

  it("colunas e linhas são lidas e escritas na mesma disposição", () => {
    const m = new Matrix(1, 2, 3, 4, 5, 6);
    const v = new Vector3D();
    const colunas = [0, 1, 2].map((i) => (m.copyColumnTo(i, v), xyz(v)));
    expect(colunas).toEqual([[1, 2, 0], [3, 4, 0], [5, 6, 1]]);
    const linhas = [0, 1, 2].map((i) => (m.copyRowTo(i, v), xyz(v)));
    expect(linhas).toEqual([[1, 3, 5], [2, 4, 6], [0, 0, 1]]);

    const n = new Matrix();
    colunas.forEach((c, i) => n.copyColumnFrom(i, new Vector3D(...c)));
    expect(String(n)).toBe(String(m));
    const o = new Matrix();
    linhas.forEach((l, i) => o.copyRowFrom(i, new Vector3D(...l)));
    expect(String(o)).toBe(String(m));
  });

  it("coluna ou linha fora de 0..2 é RangeError", () => {
    const m = new Matrix();
    const v = new Vector3D();
    expect(() => m.copyColumnFrom(3, v)).toThrow(RangeError);
    expect(() => m.copyColumnTo(-1, v)).toThrow(RangeError);
    expect(() => m.copyRowFrom(3, v)).toThrow(RangeError);
    expect(() => m.copyRowTo(3, v)).toThrow(RangeError);
  });
});

describe("Vector3D: operações", () => {
  it("as versões que modificam o vetor acompanham as que devolvem cópia", () => {
    const v = new Vector3D(1, 2, 3);
    v.incrementBy(new Vector3D(1, 1, 1));
    expect(xyz(v)).toEqual([2, 3, 4]);
    v.decrementBy(new Vector3D(2, 2, 2));
    expect(xyz(v)).toEqual([0, 1, 2]);
    v.negate();
    v.scaleBy(3);
    expect(v.equals(new Vector3D(0, -3, -6))).toBe(true);
  });

  it("normalize devolve o comprimento anterior e deixa o vetor nulo como está", () => {
    const v = new Vector3D(0, 3, 4);
    expect(v.normalize()).toBe(5);
    expect(v.length).toBeCloseTo(1, 10);
    const zero = new Vector3D();
    expect(zero.normalize()).toBe(0);
    expect(xyz(zero)).toEqual([0, 0, 0]);
  });

  it("equals e nearEquals só comparam w quando pedido", () => {
    const a = new Vector3D(1, 1, 1, 1);
    const b = new Vector3D(1, 1, 1, 2);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(b, true)).toBe(false);
    expect(a.nearEquals(b, 0.1)).toBe(true);
    expect(a.nearEquals(b, 0.1, true)).toBe(false);
    expect(a.nearEquals(new Vector3D(1.2, 1, 1), 0.1)).toBe(false);
  });

  it("ângulo, distância, eixos, cópia e texto", () => {
    expect(Vector3D.angleBetween(Vector3D.X_AXIS, Vector3D.Y_AXIS)).toBeCloseTo(Math.PI / 2, 10);
    expect(Vector3D.angleBetween(Vector3D.Z_AXIS, Vector3D.Z_AXIS)).toBe(0);
    expect(Vector3D.distance(new Vector3D(0, 0, 0), new Vector3D(0, 3, 4))).toBe(5);
    const v = new Vector3D();
    v.copyFrom(new Vector3D(4, 5, 6));
    expect(String(v.clone())).toBe("Vector3D(4, 5, 6)");
  });

  it("os eixos devolvem cópias: alterar uma não muda o eixo", () => {
    Vector3D.X_AXIS.x = 99;
    expect(Vector3D.X_AXIS.x).toBe(1);
  });
});

describe("projeção", () => {
  it("fieldOfView e focalLength fora do intervalo são RangeError e não mudam o valor", () => {
    const p = new PerspectiveProjection();
    for (const v of [0, 180, -1, NaN]) expect(() => (p.fieldOfView = v)).toThrow(RangeError);
    for (const v of [0, -5, NaN]) expect(() => (p.focalLength = v)).toThrow(RangeError);
    expect(p.fieldOfView).toBe(55);
  });

  it("focalLength e fieldOfView são duas faces do mesmo valor", () => {
    const p = new PerspectiveProjection();
    p.focalLength = 250;
    expect(p.fieldOfView).toBeCloseTo(90, 10);
  });

  it("projectionCenter é copiado na leitura e na escrita", () => {
    const p = new PerspectiveProjection();
    const centro = new Point(10, 20);
    p.projectionCenter = centro;
    centro.x = 999;
    p.projectionCenter.y = 999;
    expect(xy(p.projectionCenter)).toEqual([10, 20]);
  });

  it("projectVector divide pelo w da perspectiva e não altera a entrada", () => {
    const p = new PerspectiveProjection();
    p.focalLength = 100;
    const v = new Vector3D(10, 20, 2);
    const r = Utils3D.projectVector(p.toMatrix3D(), v);
    expect(r.x).toBeCloseTo(500, 8);
    expect(r.y).toBeCloseTo(1000, 8);
    expect(r.w).toBe(2);
    expect(xyz(v)).toEqual([10, 20, 2]);
  });

  it("pointTowards com 0 mantém a matriz e não altera a original", () => {
    const m = new Matrix3D();
    m.appendTranslation(1, 2, 3);
    const antes = Array.from(m.rawData);
    const parado = Utils3D.pointTowards(0, m, new Vector3D(10, 2, 3));
    Array.from(parado.rawData).forEach((n, i) => expect(n).toBeCloseTo(antes[i]!, 8));
    const girado = Utils3D.pointTowards(1, m, new Vector3D(10, 2, 3));
    expect(Array.from(girado.rawData)).not.toEqual(antes);
    expect(Array.from(m.rawData)).toEqual(antes);
  });
});

describe("Transform", () => {
  it("concatenatedColorTransform acumula multiplicadores e deslocamentos dos ancestrais", () => {
    const pai = new Sprite();
    const filho = new Sprite();
    pai.addChild(filho);
    pai.transform.colorTransform = new ColorTransform(0.5, 1, 1, 1, 10, 0, 0, 0);
    filho.transform.colorTransform = new ColorTransform(0.5, 1, 1, 1, 20, 0, 0, 0);
    const c = filho.transform.concatenatedColorTransform;
    expect(c.redMultiplier).toBe(0.25);
    // o deslocamento do filho passa pelo multiplicador do pai e soma o do pai
    expect(c.redOffset).toBe(20 * 0.5 + 10);
  });

  it("concatenatedMatrix soma as posições e pixelBounds mede no espaço do palco", () => {
    const pai = new Sprite();
    const filho = new Sprite();
    new Stage().addChild(pai);
    pai.addChild(filho);
    pai.x = 100;
    filho.x = 5;
    filho.graphics.beginFill(0);
    filho.graphics.drawRect(0, 0, 10, 20);
    expect(filho.transform.concatenatedMatrix.tx).toBe(105);
    expect(ret(filho.transform.pixelBounds)).toEqual([105, 0, 10, 20]);
  });

  it("matrix devolve cópia: só vale quando atribuída de volta", () => {
    const s = new Sprite();
    s.transform.matrix.tx = 50;
    expect(s.x).toBe(0);
    s.transform.matrix = new Matrix(1, 0, 0, 1, 50, 0);
    expect(s.x).toBe(50);
  });
});
