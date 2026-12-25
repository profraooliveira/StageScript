import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

export class HtmlLink extends HtmlObject {
  private get _a(): HTMLAnchorElement { return this.element as HTMLAnchorElement; }
  get href(): string { return this._a.getAttribute("href") ?? ""; }
  set href(value: string) { this._a.setAttribute("href", value); }
  get target(): string { return this._a.target; }
  set target(value: string) { this._a.target = value; }
  click(): void { this._a.click(); }
}

defaultTags.set(HtmlLink, "a");
