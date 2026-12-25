// @vitest-environment happy-dom
/** Classes `.sts` sobre elementos da página, pelo registro unificado. */
import { expect, it } from "vitest";
import * as runtime from "../src/index";
import { compileProject } from "../src/compiler";
import { typeFiles } from "./tipos";

it("sts-class instancia a classe .sts, liga instâncias nomeadas e entrega eventos do DOM", { timeout: 60_000 }, () => {
  const source = `package ui {
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlButton;
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  public class Menu extends HtmlSprite {
    public var btnStart:HtmlButton;
    public var clicks:int;
    public var added:Boolean;
    public function Menu() {
      addEventListener(Event.ADDED_TO_STAGE, onAdded);
    }
    private function onAdded(e:Event):void {
      added = btnStart != null;
      btnStart.addEventListener(MouseEvent.CLICK, onClick);
    }
    private function onClick(e:MouseEvent):void { clicks++; }
  }
}`;
  const result = compileProject({
    entry: "ui/Menu.sts",
    readFile: (p) => (p === "ui/Menu.sts" ? source : undefined),
    typeFiles,
    format: "iife",
  });
  expect(result.diagnostics).toEqual([]);
  const Menu = new Function("StageScript", `return ${result.code}`)(runtime);

  document.body.innerHTML = '<div sts-class="ui.Menu"><button id="btnStart">ok</button></div>';
  const [menu] = runtime.Html.attachAll() as any[];
  expect(menu).toBeInstanceOf(Menu);
  expect(menu.element).toBe(document.body.firstElementChild);
  expect(menu.added).toBe(true);
  document.querySelector("button")!.click();
  expect(menu.clicks).toBe(1);
  expect(runtime.getQualifiedClassName(menu)).toBe("ui::Menu");
});
