export class ColorTransform {
  redMultiplier: number;
  greenMultiplier: number;
  blueMultiplier: number;
  alphaMultiplier: number;
  redOffset: number;
  greenOffset: number;
  blueOffset: number;
  alphaOffset: number;

  constructor(redMultiplier = 1, greenMultiplier = 1, blueMultiplier = 1, alphaMultiplier = 1,
    redOffset = 0, greenOffset = 0, blueOffset = 0, alphaOffset = 0) {
    this.redMultiplier = redMultiplier;
    this.greenMultiplier = greenMultiplier;
    this.blueMultiplier = blueMultiplier;
    this.alphaMultiplier = alphaMultiplier;
    this.redOffset = redOffset;
    this.greenOffset = greenOffset;
    this.blueOffset = blueOffset;
    this.alphaOffset = alphaOffset;
  }

  get color(): number {
    return ((this.redOffset << 16) | (this.greenOffset << 8) | this.blueOffset) >>> 0;
  }
  set color(value: number) {
    this.redMultiplier = this.greenMultiplier = this.blueMultiplier = 0;
    this.redOffset = (value >> 16) & 0xff;
    this.greenOffset = (value >> 8) & 0xff;
    this.blueOffset = value & 0xff;
  }

  concat(second: ColorTransform): void {
    this.redOffset += this.redMultiplier * second.redOffset;
    this.greenOffset += this.greenMultiplier * second.greenOffset;
    this.blueOffset += this.blueMultiplier * second.blueOffset;
    this.alphaOffset += this.alphaMultiplier * second.alphaOffset;
    this.redMultiplier *= second.redMultiplier;
    this.greenMultiplier *= second.greenMultiplier;
    this.blueMultiplier *= second.blueMultiplier;
    this.alphaMultiplier *= second.alphaMultiplier;
  }

  toString(): string {
    return `(redMultiplier=${this.redMultiplier}, greenMultiplier=${this.greenMultiplier}, ` +
      `blueMultiplier=${this.blueMultiplier}, alphaMultiplier=${this.alphaMultiplier}, ` +
      `redOffset=${this.redOffset}, greenOffset=${this.greenOffset}, ` +
      `blueOffset=${this.blueOffset}, alphaOffset=${this.alphaOffset})`;
  }
}
