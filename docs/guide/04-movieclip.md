# MovieClip

Não há editor de linha do tempo: os quadros vêm de código, spritesheet, vídeo, GIF, Lottie ou HTML. A API de controle é a mesma em todos: `play`, `stop`, `gotoAndPlay`, `gotoAndStop`, `nextFrame`, `prevFrame`, `currentFrame` (começa em 1), `totalFrames`, `currentLabel`, `isPlaying`, `addFrameScript` (índice começa em 0).

**Atenção:** um MovieClip **fora do palco não avança** (no Flash avançava). A mídia dele pausa e retoma ao voltar.

## Quadros desenhados e biblioteca de símbolos

`Library` faz o papel da Biblioteca do Flash, com "Linkage → Class".

```actionscript
package {
  import stagescript.display.Library;
  import stagescript.display.MovieClip;
  import stagescript.display.Sprite;

  public class Main extends Sprite {
    public function Main() {
      Library.define("Pisca", {
        frames: [
          function(g:*):void { g.beginFill(0xFF0000); g.drawCircle(0, 0, 20); },
          function(g:*):void { g.beginFill(0x00FF00); g.drawCircle(0, 0, 20); },
          function(g:*):void { g.beginFill(0x0000FF); g.drawCircle(0, 0, 20); }
        ],
        labels: { vermelho: 1, azul: 3 },
        frameRate: 4
      });
      Library.link("Pisca", Pisca);

      var luz:MovieClip = Library.create("Pisca");
      luz.x = luz.y = 60;
      addChild(luz);
    }
  }
}
```

```actionscript
package {
  import stagescript.display.MovieClip;

  public class Pisca extends MovieClip {
    public function Pisca() {
      addFrameScript(2, chegouNoAzul);
    }

    private function chegouNoAzul():void {
      trace(currentLabel, currentFrame, "de", totalFrames);
      gotoAndPlay("vermelho");
    }
  }
}
```

Um quadro também pode ser um `BitmapData`, uma região `{ bitmapData, rect }` ou uma lista de filhos `{ symbol, name, x, y, ... }`. Para acessar um filho nomeado, declare a variável na classe (`public var braco:MovieClip;`).

## Spritesheet

```actionscript
package {
  import stagescript.display.Library;
  import stagescript.display.MovieClip;
  import stagescript.display.Sprite;

  public class Main extends Sprite {
    public function Main() {
      Library.loadSpriteSheet("heroi.png", { frameWidth: 64, frameHeight: 64 }).then(montar);
    }

    private function montar(folha:*):void {
      Library.defineFromSheet("Heroi", folha, { labels: { parado: 1, correndo: 5 }, frameRate: 12 });
      var heroi:MovieClip = Library.create("Heroi");
      addChild(heroi);
      heroi.gotoAndPlay("correndo");
    }
  }
}
```

## Vídeo, GIF e Lottie

A mídia carrega de forma assíncrona: espere `Event.COMPLETE` (ou `IOErrorEvent.IO_ERROR`). `goto` e `addFrameScript` chamados antes valem depois.

```actionscript
package {
  import stagescript.display.MovieClip;
  import stagescript.display.Sprite;
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;

  public class Main extends Sprite {
    private var filme:MovieClip = MovieClip.fromVideo("abertura.webm", { frameRate: 30, muted: true });
    private var gif:MovieClip = MovieClip.fromGif("fogo.gif");
    private var vetor:MovieClip = MovieClip.fromLottie("logo.json");

    public function Main() {
      addChild(filme);
      gif.x = 340;
      addChild(gif);
      vetor.y = 250;
      addChild(vetor);
      filme.addEventListener(Event.COMPLETE, carregou);
      stage.addEventListener(MouseEvent.CLICK, clicou);
    }

    private function carregou(e:Event):void {
      trace(filme.duration, "s =", filme.totalFrames, "quadros");
      filme.addLabel("fim", { time: filme.duration - 1 });
    }

    private function clicou(e:MouseEvent):void {
      gif.gotoAndStop(1);
      filme.playbackRate = 0.5;
      filme.gotoTimeAndPlay(2.5); // segundos
    }
  }
}
```

Também há `currentTime`, `duration`, `loop`, `playbackRate` e `frameRate`.

**Limitações**
- O seek de **vídeo** por quadro é aproximado: o navegador não garante o quadro exato. `frameRate` no vídeo só numera os quadros. Para precisão de quadro, use GIF, Lottie ou spritesheet.
- Vídeo com som pode não iniciar sozinho antes de um clique (regra do navegador).
- No vídeo, `soundTransform.pan` não tem efeito.
- **Lottie** precisa do pacote `lottie-web`. No navegador, acrescente à página:

```html
<script type="importmap">
  { "imports": { "lottie-web": "https://cdn.jsdelivr.net/npm/lottie-web@5.13.0/+esm" } }
</script>
```

## Linha do tempo no HTML: `<sts-movieclip>`

```html
<sts-movieclip id="semaforo" frame-rate="1">
  <sts-frame label="pare">🔴</sts-frame>
  <sts-frame label="atencao">🟡</sts-frame>
  <sts-frame label="siga" duration="3">🟢</sts-frame>
</sts-movieclip>

<sts-movieclip src="fogo.gif" autoplay="false"></sts-movieclip>
```

Sem `sts-frame` e sem `src`, ele controla as animações CSS dos elementos internos. Atributos: `frame-rate`, `autoplay`, `loop` (ligados; `="false"` desliga), `muted`, `type`, `renderer`.

```actionscript
package {
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  import stagescript.html.HtmlDocument;
  import stagescript.html.HtmlMovieClip;

  public class Main extends HtmlDocument {
    public var semaforo:HtmlMovieClip;

    public function Main() {
      addEventListener(Event.ADDED_TO_STAGE, iniciar);
    }

    private function iniciar(e:Event):void {
      semaforo.addEventListener(MouseEvent.CLICK, parar);
    }

    private function parar(e:MouseEvent):void {
      semaforo.gotoAndStop("pare");
    }
  }
}
```

Exemplo em TypeScript com as três fontes de mídia: `demo/movieclip/` (`npm run dev`).

Próximo: [3D](05-3d.md).
