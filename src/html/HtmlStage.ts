import { Stage } from "../display/Stage";
import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

/** `<html-stage width height frame-rate background-color>`: o palco Flash dentro da página. */
export class HtmlStage extends HtmlObject {
  /** @internal */ _displayStage: Stage | null = null;

  /**
   * O `Stage` do canvas embutido (`stage` é o `HtmlDocument`). Criado no primeiro acesso,
   * sem iniciar o laço de quadros. Canvas já existente como filho é reaproveitado.
   */
  get displayStage(): Stage {
    if (this._displayStage) return this._displayStage;
    const number = (name: string, fallback: number): number =>
      Number((this.element.getAttribute(name) ?? "").replace("#", "0x") || fallback);
    let canvas = this.element.querySelector("canvas");
    const options: ConstructorParameters<typeof Stage>[1] = {
      width: number("width", canvas?.width ?? 550),
      height: number("height", canvas?.height ?? 400),
      frameRate: number("frame-rate", 24),
    };
    if (this.element.hasAttribute("background-color")) options.backgroundColor = number("background-color", 0xffffff);
    if (!canvas) {
      canvas = this.element.ownerDocument.createElement("canvas");
      canvas.width = options.width!;
      canvas.height = options.height!;
      this.element.appendChild(canvas);
    }
    return (this._displayStage = new Stage(canvas, options));
  }

  /** @internal Para o loader entregar um Stage que ele mesmo criou. */
  _setDisplayStage(stage: Stage): void {
    if (this._displayStage && this._displayStage !== stage) this._displayStage._dispose();
    this._displayStage = stage;
  }
}

defaultTags.set(HtmlStage, "html-stage");
