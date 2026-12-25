import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

export class HtmlButton extends HtmlObject {
  private get _button(): HTMLButtonElement { return this.element as HTMLButtonElement; }
  get label(): string { return this.text; }
  set label(value: string) { this.text = value; }
  get enabled(): boolean { return !this._button.disabled; }
  set enabled(value: boolean) { this._button.disabled = !value; }
  /** Simula o clique do usuário. */
  click(): void { this._button.click(); }
}

defaultTags.set(HtmlButton, "button");
