# Início rápido

Você escreve arquivos `.sts` (sintaxe ActionScript 3) e os referencia numa página HTML, como fazia com um SWF.

## 1. Gere o runtime

Requer Node 22.12 ou mais novo.

```bash
git clone https://github.com/profraooliveira/StageScript.git
cd StageScript
npm install
npm run build
```

Isso cria `dist/`: `stagescript.browser.js` (runtime e loader), `stagescript.compiler.js` (compilador, baixado só quando a página tem `.sts`) e `stagescript-types.json` (tipos). Os três precisam ficar na mesma pasta.

## 2. Modo componente: `<html-stage>`

Crie a pasta `ola/` na raiz do projeto, com `index.html`:

```html
<!doctype html>
<meta charset="utf-8">
<html-stage src="Main.sts" width="640" height="360" frame-rate="60" background-color="#20232e"></html-stage>
<script src="../dist/stagescript.browser.js"></script>
```

e `Main.sts`:

```actionscript Main
var speed:Number = 4;

graphics.beginFill(0xFF5A5F);
graphics.drawCircle(0, 0, 30);
graphics.endFill();
y = 180;

addEventListener(Event.ENTER_FRAME, onFrame);
stage.addEventListener(MouseEvent.CLICK, onClick);

function onFrame(e:Event):void {
  x = (x + speed + stage.stageWidth) % stage.stageWidth;
}

function onClick(e:MouseEvent):void {
  speed = -speed;
}
```

Isso é um **roteiro**: um arquivo sem `package`. As instruções rodam uma vez, na ordem, quando o programa entra no palco, e `stage` já vale. Não há `import`: o que é do runtime (`Sprite`, `Event`, `TextField`…) já está disponível.

### A mesma coisa com classe

Para projetos maiores, o recomendado é declarar a classe. O roteiro acima equivale a este `Main.sts`:

```actionscript
package {
  import stagescript.display.Sprite;
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;

  public class Main extends Sprite {
    private var speed:Number = 4;

    public function Main() {
      graphics.beginFill(0xFF5A5F);
      graphics.drawCircle(0, 0, 30);
      graphics.endFill();
      y = 180;
      addEventListener(Event.ENTER_FRAME, onFrame);
      stage.addEventListener(MouseEvent.CLICK, onClick);
    }

    private function onFrame(e:Event):void {
      x = (x + speed + stage.stageWidth) % stage.stageWidth;
    }

    private function onClick(e:MouseEvent):void {
      speed = -speed;
    }
  }
}
```

A classe pública tem o nome do arquivo (no roteiro também: `Main.sts` vira a classe `Main`). Como no Flash, `stage` já vale no construtor da document class.

## 3. Sirva por HTTP e abra

O loader usa `fetch`, então `file://` não funciona. Na raiz do projeto:

```bash
npm run server
```

Abra <http://localhost:8080/ola/>.

## Modo página inteira: `<script type="text/stagescript">`

```html
<!doctype html>
<meta charset="utf-8">
<script type="text/stagescript" src="Main.sts" data-target="page"></script>
<script src="../dist/stagescript.browser.js"></script>
```

`data-target="page"` cria um canvas que ocupa a janela (sem escala, alinhado no topo à esquerda, com `Event.RESIZE`). Um seletor (`data-target="#area"`) põe o palco dentro do elemento. O mesmo `Main.sts` serve nos dois modos.

O código também pode ficar na própria tag (sem `src`), como roteiro:

```html
<script type="text/stagescript" data-target="#area">
  graphics.beginFill(0x00C2FF);
  graphics.drawRect(10, 10, 80, 80);
</script>
```

ou com um `package` que declare uma `public class`:

```html
<script type="text/stagescript" data-target="#area">
  package { import stagescript.display.Sprite;
    public class Ola extends Sprite {
      public function Ola() { graphics.beginFill(0x00C2FF); graphics.drawRect(10, 10, 80, 80); }
    } }
</script>
```

## Se algo der errado

Erros de compilação aparecem no console e num painel sobre o palco, no formato `arquivo:linha:coluna - mensagem`.

Próximo: [a linguagem](02-linguagem.md), que explica o que um roteiro pode e não pode ter.
