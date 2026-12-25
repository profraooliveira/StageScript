import { HtmlObject } from "./HtmlObject";
import { defaultTags, guard } from "./registry";

export interface HtmlSelectItem { label: string; data: string }

/** `select`, com a API do ComboBox do Flash. */
export class HtmlSelect extends HtmlObject {
  private get _select(): HTMLSelectElement { return this.element as HTMLSelectElement; }
  get value(): string { return this._select.value; }
  set value(value: string) { this._select.value = value; }
  get selectedIndex(): number { return this._select.selectedIndex; }
  set selectedIndex(value: number) { this._select.selectedIndex = value; }
  get length(): number { return this._select.options.length; }
  get enabled(): boolean { return !this._select.disabled; }
  set enabled(value: boolean) { this._select.disabled = !value; }

  get selectedItem(): HtmlSelectItem | null {
    return this.selectedIndex < 0 ? null : this.getItemAt(this.selectedIndex);
  }

  getItemAt(index: number): HtmlSelectItem {
    const option = this._option(index);
    return { label: option.text, data: option.value };
  }

  addItem(label: string, data: string = label): void {
    guard.check?.(this.element, null);
    const option = this.element.ownerDocument.createElement("option");
    option.text = label;
    option.value = data;
    this._select.appendChild(option);
  }

  removeItemAt(index: number): void {
    const option = this._option(index);
    guard.check?.(this.element, option);
    option.remove();
  }
  removeAll(): void { this.text = ""; }

  private _option(index: number): HTMLOptionElement {
    const option = this._select.options[index];
    if (!option) throw new RangeError("O índice fornecido está fora dos limites.");
    return option;
  }
}

defaultTags.set(HtmlSelect, "select");
