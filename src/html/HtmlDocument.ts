import { HtmlSprite } from "./HtmlSprite";
import { defaultTags, wrap } from "./registry";
import { frameState } from "./frameLoop";
import type { HtmlObject } from "./HtmlObject";

/** O "palco" da página (`body`). Coordenadas globais são as da página. */
export class HtmlDocument extends HtmlSprite {
  get stageWidth(): number { return this.element.ownerDocument.defaultView?.innerWidth ?? 0; }
  get stageHeight(): number { return this.element.ownerDocument.defaultView?.innerHeight ?? 0; }

  /** Taxa do ENTER_FRAME de todos os objetos da página. */
  get frameRate(): number { return frameState.frameRate; }
  set frameRate(value: number) { frameState.frameRate = Math.min(1000, Math.max(0.01, value)); }

  get focus(): HtmlObject | null {
    const doc = this.element.ownerDocument;
    const active = doc.activeElement;
    return active && active !== doc.body && active !== doc.documentElement ? wrap(active) : null;
  }
  set focus(target: HtmlObject | null) {
    if (!target) {
      (this.element.ownerDocument.activeElement as HTMLElement | null)?.blur?.();
      return;
    }
    const element = target.element;
    // no Flash qualquer InteractiveObject recebe foco
    if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) element.setAttribute("tabindex", "-1");
    element.focus();
  }

  get title(): string { return this.element.ownerDocument.title; }
  set title(value: string) { this.element.ownerDocument.title = value; }
}

defaultTags.set(HtmlDocument, "body");
