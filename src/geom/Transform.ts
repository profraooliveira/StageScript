import type { DisplayObject } from "../display/DisplayObject";
import { ColorTransform } from "./ColorTransform";
import type { Matrix } from "./Matrix";
import type { Rectangle } from "./Rectangle";

/** Como no AS3, os getters devolvem cópias: altere e atribua de volta. */
export class Transform {
  private readonly _target: DisplayObject;

  constructor(displayObject: DisplayObject) {
    this._target = displayObject;
  }

  get matrix(): Matrix {
    return this._target._getMatrix();
  }
  set matrix(value: Matrix) {
    this._target._setMatrix(value);
  }

  get concatenatedMatrix(): Matrix {
    return this._target._concatenatedMatrix();
  }

  get colorTransform(): ColorTransform {
    return this._target._getColorTransform();
  }
  set colorTransform(value: ColorTransform) {
    this._target._setColorTransform(value);
  }

  get concatenatedColorTransform(): ColorTransform {
    let rm = 1, gm = 1, bm = 1, am = 1, ro = 0, go = 0, bo = 0, ao = 0;
    for (let o: DisplayObject | null = this._target; o; o = o.parent) {
      const c = o._getColorTransform();
      ro = ro * c.redMultiplier + c.redOffset;
      go = go * c.greenMultiplier + c.greenOffset;
      bo = bo * c.blueMultiplier + c.blueOffset;
      ao = ao * c.alphaMultiplier + c.alphaOffset;
      rm *= c.redMultiplier;
      gm *= c.greenMultiplier;
      bm *= c.blueMultiplier;
      am *= c.alphaMultiplier;
    }
    return new ColorTransform(rm, gm, bm, am, ro, go, bo, ao);
  }

  get pixelBounds(): Rectangle {
    return this._target.getBounds(this._target.stage ?? this._target.root ?? this._target);
  }
}
