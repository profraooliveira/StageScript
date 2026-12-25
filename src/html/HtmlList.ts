import { HtmlObject } from "./HtmlObject";
import { defaultTags, wrap } from "./registry";

/** `ul` e `ol`. */
export class HtmlList extends HtmlObject {
  get length(): number { return this.numChildren; }
  get items(): HtmlObject[] { return Array.from(this.element.children, wrap); }
  getItemAt(index: number): HtmlObject { return this.getChildAt(index); }

  /** Cria um `li` com o texto ou o objeto dado. */
  addItem(content: string | HtmlObject): HtmlObject {
    const item = wrap(this.element.ownerDocument.createElement("li"));
    if (typeof content === "string") item.text = content;
    else item.addChild(content);
    return this.addChild(item);
  }

  removeItemAt(index: number): HtmlObject { return this.removeChildAt(index); }
  removeAll(): void { this.removeChildren(); }
}

defaultTags.set(HtmlList, "ul");
