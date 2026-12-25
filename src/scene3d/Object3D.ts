import { ArgumentError } from "../errors/ArgumentError";
import { EventDispatcher } from "../events/EventDispatcher";
import { Matrix3D } from "../geom/Matrix3D";
import { Vector3D } from "../geom/Vector3D";

const DEG = Math.PI / 180;

/** Matriz T(posição + pivô) · Rz · Ry · Rx · S · T(-pivô). */
function compose(v: readonly number[], p: Vector3D): Matrix3D {
  const [x, y, z, rx, ry, rz, sx, sy, sz] = v as [number, number, number, number, number, number, number, number, number];
  const cx = Math.cos(rx * DEG), snx = Math.sin(rx * DEG);
  const cy = Math.cos(ry * DEG), sny = Math.sin(ry * DEG);
  const cz = Math.cos(rz * DEG), snz = Math.sin(rz * DEG);
  const d = [
    cy * cz * sx, cy * snz * sx, -sny * sx, 0,
    (snx * sny * cz - cx * snz) * sy, (snx * sny * snz + cx * cz) * sy, snx * cy * sy, 0,
    (cx * sny * cz + snx * snz) * sz, (cx * sny * snz - snx * cz) * sz, cx * cy * sz, 0,
    0, 0, 0, 1,
  ];
  d[12] = x + p.x - (d[0]! * p.x + d[4]! * p.y + d[8]! * p.z);
  d[13] = y + p.y - (d[1]! * p.x + d[5]! * p.y + d[9]! * p.z);
  d[14] = z + p.z - (d[2]! * p.x + d[6]! * p.y + d[10]! * p.z);
  return new Matrix3D(d);
}

/**
 * Nó do grafo de cena. Sistema destro com Y para cima (o mesmo do glTF): +x direita,
 * +y cima, +z na direção de quem olha a cena pela câmera padrão. Ângulos em graus.
 * `parent` faz os eventos (ex.: `MouseEvent3D`) borbulharem pelo grafo.
 */
export class Object3D extends EventDispatcher {
  name = "";
  visible = true;
  /** `false` tira o objeto (não os filhos) do picking. */
  mouseEnabled = true;

  /** x, y, z, rotationX/Y/Z, scaleX/Y/Z */
  private _values = [0, 0, 0, 0, 0, 0, 1, 1, 1];
  private _pivot = new Vector3D();
  /** matriz atribuída por `transform`; vale até um componente ser alterado */
  private _matrix: Matrix3D | null = null;
  private _parent: Object3D | null = null;
  /** @internal */
  _children: Object3D[] = [];

  get x(): number { return this._values[0]!; }
  set x(v: number) { this._set(0, v); }
  get y(): number { return this._values[1]!; }
  set y(v: number) { this._set(1, v); }
  get z(): number { return this._values[2]!; }
  set z(v: number) { this._set(2, v); }
  get rotationX(): number { return this._values[3]!; }
  set rotationX(v: number) { this._set(3, v); }
  get rotationY(): number { return this._values[4]!; }
  set rotationY(v: number) { this._set(4, v); }
  get rotationZ(): number { return this._values[5]!; }
  set rotationZ(v: number) { this._set(5, v); }
  get scaleX(): number { return this._values[6]!; }
  set scaleX(v: number) { this._set(6, v); }
  get scaleY(): number { return this._values[7]!; }
  set scaleY(v: number) { this._set(7, v); }
  get scaleZ(): number { return this._values[8]!; }
  set scaleZ(v: number) { this._set(8, v); }

  /** Ponto local em torno do qual rotação e escala acontecem. Trocar o pivô não move o objeto. */
  get pivot(): Vector3D { return this._pivot.clone(); }
  set pivot(value: Vector3D) {
    const matrix = this.transform;
    this._pivot = value.clone();
    if (this._matrix) return;
    const moved = compose(this._values, this._pivot).position;
    const original = matrix.position;
    this._values[0]! += original.x - moved.x;
    this._values[1]! += original.y - moved.y;
    this._values[2]! += original.z - moved.z;
  }

  /** Matriz local (cópia; atribua de volta para aplicar mudanças). */
  get transform(): Matrix3D {
    return this._matrix ? this._matrix.clone() : compose(this._values, this._pivot);
  }
  set transform(value: Matrix3D) {
    const [t, r, s] = value.decompose() as [Vector3D, Vector3D, Vector3D];
    const v = [0, 0, 0, r.x / DEG, r.y / DEG, r.z / DEG, s.x, s.y, s.z];
    const offset = compose(v, this._pivot).position;
    v[0] = t.x - offset.x;
    v[1] = t.y - offset.y;
    v[2] = t.z - offset.z;
    this._values = v;
    this._matrix = value.clone();
  }

  /** Matriz local → mundo. */
  get sceneTransform(): Matrix3D {
    const out = this.transform;
    for (let p = this._parent; p; p = p._parent) out.append(p.transform);
    return out;
  }

  get scenePosition(): Vector3D { return this.sceneTransform.position; }

  get parent(): Object3D | null { return this._parent; }
  get numChildren(): number { return this._children.length; }

  addChild<T extends Object3D>(child: T): T {
    for (let p: Object3D | null = this; p; p = p._parent) {
      if (p === child) throw new ArgumentError("Um Object3D não pode ser filho de si mesmo ou de um descendente");
    }
    child._parent?.removeChild(child);
    child._parent = this;
    this._children.push(child);
    return child;
  }

  removeChild<T extends Object3D>(child: T): T {
    const index = this._children.indexOf(child);
    if (index < 0) throw new ArgumentError("O Object3D informado não é filho deste objeto");
    this._children.splice(index, 1);
    child._parent = null;
    return child;
  }

  getChildAt(index: number): Object3D {
    const child = this._children[index];
    if (!child) throw new RangeError("Índice de filho fora do intervalo");
    return child;
  }

  /** Só filhos diretos, como no AS3. */
  getChildByName(name: string): Object3D | null {
    return this._children.find((c) => c.name === name) ?? null;
  }

  /** Extensão: busca em toda a subárvore (ex.: `modelo.findChild("roda_dianteira_esq")`). */
  findChild(name: string): Object3D | null {
    for (const child of this._children) {
      const found = child.name === name ? child : child.findChild(name);
      if (found) return found;
    }
    return null;
  }

  contains(object: Object3D): boolean {
    for (let p: Object3D | null = object; p; p = p._parent) if (p === this) return true;
    return false;
  }

  /** Extensão: copia a subárvore; geometrias e materiais são compartilhados. */
  clone(): Object3D {
    return this._copyTo(new Object3D());
  }

  /** @internal */
  _copyTo<T extends Object3D>(target: T): T {
    target.name = this.name;
    target.visible = this.visible;
    target.mouseEnabled = this.mouseEnabled;
    target._values = this._values.slice();
    target._pivot = this._pivot.clone();
    target._matrix = this._matrix?.clone() ?? null;
    for (const child of this._children) target.addChild(child.clone());
    return target;
  }

  private _set(index: number, value: number): void {
    this._values[index] = value;
    this._matrix = null;
  }
}
