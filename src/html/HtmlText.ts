import { HtmlObject } from "./HtmlObject";
import { defaultTags, guard } from "./registry";

/** `p`, `h1`..`h6`, `label`, `li`. */
export class HtmlText extends HtmlObject {
  get length(): number { return this.text.length; }
  appendText(value: string): void {
    guard.check?.(this.element, null);
    this.element.appendChild(this.element.ownerDocument.createTextNode(value));
  }

  /** Cor 0xRRGGBB, como no TextField. */
  get textColor(): number {
    const color = this.element.style.color;
    if (color.startsWith("#")) return parseInt(color.slice(1), 16);
    const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? []).map(Number);
    return (r << 16) | (g << 8) | b;
  }
  set textColor(value: number) {
    this.element.style.color = `#${(value & 0xffffff).toString(16).padStart(6, "0")}`;
  }
}

defaultTags.set(HtmlText, "p");
