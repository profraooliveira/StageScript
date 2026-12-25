import type { FrameLabel } from "./FrameLabel";

export class Scene {
  private _name: string;
  private _labels: FrameLabel[];
  private _numFrames: number;

  constructor(name: string, labels: FrameLabel[], numFrames: number) {
    this._name = name;
    this._labels = labels;
    this._numFrames = numFrames;
  }

  get name(): string {
    return this._name;
  }

  get labels(): FrameLabel[] {
    return this._labels.slice();
  }

  get numFrames(): number {
    return this._numFrames;
  }
}
