# Palco 2D

A lista de exibição é a do Flash, desenhada num `<canvas>`: `addChild`, `removeChild`, `x`, `y`, `rotation`, `alpha`, `visible`, `mask`, `blendMode`, `getBounds`, `hitTestObject`, `localToGlobal`. O palco padrão tem 24 quadros por segundo e fundo branco.

## Sprite, Shape, Graphics e eventos

```actionscript
package {
  import stagescript.display.Shape;
  import stagescript.display.Sprite;
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  import stagescript.events.KeyboardEvent;
  import stagescript.ui.Keyboard;

  public class Main extends Sprite {
    private var caixa:Sprite = new Sprite();

    public function Main() {
      var fundo:Shape = new Shape();
      fundo.graphics.lineStyle(2, 0x333333);
      fundo.graphics.beginFill(0xEEEEEE);
      fundo.graphics.drawRoundRect(10, 10, 300, 200, 16);
      fundo.graphics.endFill();
      addChild(fundo);

      caixa.graphics.beginFill(0x00C2FF);
      caixa.graphics.drawRect(-25, -25, 50, 50);
      caixa.x = 100;
      caixa.y = 100;
      caixa.buttonMode = true;
      addChild(caixa);

      // fluxo do evento: captura (palco) -> alvo (caixa) -> bolha (palco)
      stage.addEventListener(MouseEvent.CLICK, naCaptura, true);
      caixa.addEventListener(MouseEvent.CLICK, naCaixa);
      stage.addEventListener(MouseEvent.CLICK, naBolha);

      caixa.addEventListener(MouseEvent.MOUSE_DOWN, arrastar);
      stage.addEventListener(MouseEvent.MOUSE_UP, soltar);
      stage.addEventListener(KeyboardEvent.KEY_DOWN, tecla);
    }

    private function naCaptura(e:MouseEvent):void { trace("captura", e.eventPhase); }
    private function naCaixa(e:MouseEvent):void { trace("alvo", e.localX, e.localY); }
    private function naBolha(e:MouseEvent):void { trace("bolha", e.stageX, e.stageY); }

    private function arrastar(e:MouseEvent):void { caixa.startDrag(); }
    private function soltar(e:MouseEvent):void { caixa.stopDrag(); }

    private function tecla(e:KeyboardEvent):void {
      if (e.keyCode == Keyboard.LEFT) caixa.x -= 10;
      if (e.keyCode == Keyboard.RIGHT) caixa.x += 10;
      if (e.keyCode == Keyboard.SPACE) caixa.rotation += 15;
    }
  }
}
```

## Celular: palco que cabe na tela, e toque

O `<html-stage width height>` é desenhado no tamanho declarado. Para ele encolher em telas estreitas sem mudar a proporção, declare o viewport e dimensione o elemento e o canvas por CSS (`!important` porque o loader e o palco escrevem `display` e tamanho no próprio elemento):

```html
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html-stage { display: block !important; width: min(100%, 640px); aspect-ratio: 640 / 400; }
  html-stage canvas:not([data-stage3d]) { display: block; width: 100% !important; height: 100% !important; }
</style>
<html-stage src="Main.sts" width="640" height="400"></html-stage>
```

As coordenadas do programa não mudam: `stageWidth` e `stageHeight` continuam 640 e 400. Um dedo na tela chega como mouse (`CLICK`, `MOUSE_DOWN`, `MOUSE_MOVE`, `MOUSE_UP`), e a pinça com dois dedos chega como `MOUSE_WHEEL`. Teclado não existe no toque: ofereça botões ou gestos. As demos usam a versão completa dessa regra, em [`demo/demo.css`](../../demo/demo.css).

## TextField

```actionscript
package {
  import stagescript.display.Sprite;
  import stagescript.events.Event;
  import stagescript.text.TextField;
  import stagescript.text.TextFieldAutoSize;
  import stagescript.text.TextFieldType;
  import stagescript.text.TextFormat;

  public class Main extends Sprite {
    private var eco:TextField = new TextField();
    private var entrada:TextField = new TextField();

    public function Main() {
      entrada.type = TextFieldType.INPUT;
      entrada.border = true;
      entrada.width = 200;
      entrada.height = 24;
      entrada.restrict = "a-zA-Z ";
      entrada.addEventListener(Event.CHANGE, mudou);
      addChild(entrada);

      eco.defaultTextFormat = new TextFormat("Arial", 20, 0x222222, true);
      eco.autoSize = TextFieldAutoSize.LEFT;
      eco.y = 40;
      addChild(eco);
      stage.focus = entrada;
    }

    private function mudou(e:Event):void {
      eco.text = "Olá, " + entrada.text;
    }
  }
}
```

## Imagens: Loader, Bitmap e BitmapData

```actionscript
package {
  import stagescript.display.Bitmap;
  import stagescript.display.BitmapData;
  import stagescript.display.Loader;
  import stagescript.display.Sprite;
  import stagescript.events.Event;
  import stagescript.events.IOErrorEvent;
  import stagescript.net.URLRequest;

  public class Main extends Sprite {
    private var loader:Loader = new Loader();

    public function Main() {
      var pixels:BitmapData = new BitmapData(64, 64, false, 0x333333);
      pixels.setPixel(10, 10, 0xFFFFFF);
      addChild(new Bitmap(pixels));

      loader.x = 80;
      loader.contentLoaderInfo.addEventListener(Event.COMPLETE, pronto);
      loader.contentLoaderInfo.addEventListener(IOErrorEvent.IO_ERROR, falhou);
      loader.load(new URLRequest("foto.png"));
      addChild(loader);
    }

    private function pronto(e:Event):void { trace(loader.width, loader.height); }
    private function falhou(e:IOErrorEvent):void { trace(e.text); }
  }
}
```

Caminhos são relativos à página. `Loader` carrega só imagens.

## Som, Timer, SharedObject e URLLoader

```actionscript
package {
  import stagescript.display.Sprite;
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  import stagescript.events.TimerEvent;
  import stagescript.media.Sound;
  import stagescript.media.SoundTransform;
  import stagescript.net.SharedObject;
  import stagescript.net.URLLoader;
  import stagescript.net.URLRequest;
  import stagescript.utils.Timer;

  public class Main extends Sprite {
    private var musica:Sound = new Sound(new URLRequest("musica.mp3"));
    private var relogio:Timer = new Timer(1000, 10);
    private var dados:URLLoader = new URLLoader();

    public function Main() {
      var salvo:SharedObject = SharedObject.getLocal("jogo");
      salvo.data.visitas = int(salvo.data.visitas) + 1;
      salvo.flush();

      relogio.addEventListener(TimerEvent.TIMER, segundo);
      relogio.start();

      dados.addEventListener(Event.COMPLETE, chegou);
      dados.load(new URLRequest("fases.json"));

      stage.addEventListener(MouseEvent.CLICK, tocar);
    }

    private function tocar(e:MouseEvent):void {
      // navegadores só liberam áudio depois de um gesto do usuário
      musica.play(0, 0, new SoundTransform(0.5));
    }

    private function segundo(e:TimerEvent):void { trace(relogio.currentCount); }
    private function chegou(e:Event):void { trace(JSON.parse(dados.data).length); }
  }
}
```

`SharedObject` usa o `localStorage`.

Próximo: [MovieClip](04-movieclip.md).
