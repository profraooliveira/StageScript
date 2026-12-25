import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

/** `input` e `textarea`; `text` é o valor, como num TextField de entrada. */
export class HtmlInput extends HtmlObject {
  private get _input(): HTMLInputElement { return this.element as HTMLInputElement; }
  get value(): string { return this._input.value; }
  set value(value: string) { this._input.value = value; }
  override get text(): string { return this._input.value; }
  override set text(value: string) { this._input.value = value; }
  get type(): string { return this._input.type; }
  set type(value: string) { this._input.type = value; }
  get checked(): boolean { return this._input.checked; }
  set checked(value: boolean) { this._input.checked = value; }
  get selected(): boolean { return this.checked; }
  set selected(value: boolean) { this.checked = value; }
  get enabled(): boolean { return !this._input.disabled; }
  set enabled(value: boolean) { this._input.disabled = !value; }
  get editable(): boolean { return !this._input.readOnly; }
  set editable(value: boolean) { this._input.readOnly = !value; }
  get placeholder(): string { return this._input.placeholder; }
  set placeholder(value: string) { this._input.placeholder = value; }
  /** 0 = sem limite, como no TextField. */
  get maxChars(): number { return Number(this._input.getAttribute("maxlength") ?? 0); }
  set maxChars(value: number) {
    if (value > 0) this._input.setAttribute("maxlength", String(value));
    else this._input.removeAttribute("maxlength");
  }
  get displayAsPassword(): boolean { return this._input.type === "password"; }
  set displayAsPassword(value: boolean) { this._input.type = value ? "password" : "text"; }
  setSelection(beginIndex: number, endIndex: number): void { this._input.setSelectionRange(beginIndex, endIndex); }
  selectAll(): void { this._input.select(); }
}

defaultTags.set(HtmlInput, "input");
