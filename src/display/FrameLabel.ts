import { EventDispatcher } from "../events/EventDispatcher";

export class FrameLabel extends EventDispatcher {
  private _name: string;
  private _frameNumber: number;

  constructor(name: string, frame: number) {
    super();
    this._name = name;
    this._frameNumber = frame;
  }

  get name(): string {
    return this._name;
  }

  get frame(): number {
    return this._frameNumber;
  }
}
