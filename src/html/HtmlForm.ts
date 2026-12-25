import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

/** `form`. Eventos "submit"/"reset"; `preventDefault()` cancela o envio. */
export class HtmlForm extends HtmlObject {
  private get _form(): HTMLFormElement { return this.element as HTMLFormElement; }
  get action(): string { return this._form.getAttribute("action") ?? ""; }
  set action(value: string) { this._form.setAttribute("action", value); }
  get method(): string { return this._form.method; }
  set method(value: string) { this._form.method = value; }
  /** Dispara "submit" (diferente de `form.submit()` do DOM, que o pula). */
  submit(): void { this._form.requestSubmit(); }
  reset(): void { this._form.reset(); }

  /** Campos com `name`; nomes repetidos viram Array. */
  getData(): Record<string, any> {
    const view: any = this.element.ownerDocument.defaultView;
    const data: Record<string, any> = {};
    new view.FormData(this._form).forEach((value: unknown, key: string) => {
      data[key] = !(key in data) ? value : ([] as unknown[]).concat(data[key], value);
    });
    return data;
  }
}

defaultTags.set(HtmlForm, "form");
