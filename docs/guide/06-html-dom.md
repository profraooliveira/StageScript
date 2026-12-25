# HTML e DOM como classes (`stagescript.html.*`)

Cada elemento da página é um objeto com API parecida com a do `DisplayObject`. A lista de exibição é a árvore do DOM.

## Mapeamento padrão

| Tags | Classe |
|---|---|
| `div section article main nav header footer aside span` | `HtmlSprite` |
| `body` | `HtmlDocument` (o "palco" da página) |
| `img` | `HtmlImage` |
| `button` | `HtmlButton` |
| `input textarea` | `HtmlInput` |
| `select` | `HtmlSelect` |
| `form` | `HtmlForm` |
| `a` | `HtmlLink` |
| `p h1`–`h6` `label li` | `HtmlText` |
| `ul ol` | `HtmlList` |
| `video` / `audio` | `HtmlVideo` / `HtmlAudio` |
| `canvas` | `HtmlCanvas` |
| `html-stage` | `HtmlStage` (`displayStage` dá o `Stage` do canvas) |
| `sts-movieclip` | `HtmlMovieClip` |
| qualquer outra tag **com hífen** | `HtmlComponent` |
| demais | `HtmlObject` |

## Ligando classes à página

Três formas:

1. **A página inteira**: `<script type="text/stagescript" src="Main.sts" data-target="page">` com `Main extends HtmlDocument`.
2. **Um elemento**: `<div sts-class="ui.Painel">`. A classe é compilada junto com o que a página carrega: é preciso haver pelo menos um `<script type="text/stagescript">` ou um `<html-stage src="...">`. Sem nenhum dos dois, nada é carregado e o console mostra um aviso.
3. **Por tag ou seletor CSS**, no código: `Html.map(".cartao", Cartao)`. Seletor vence tag; entre seletores vence o mais específico. Vale para elementos embrulhados **depois** da chamada. `Html.unmap` desfaz.

```html
<div id="placar" sts-class="ui.Placar">
  <h2 id="titulo">Placar</h2>
  <input sts-name="campo" placeholder="seu nome">
  <button id="salvar">Salvar</button>
  <ul id="lista"></ul>
</div>
```

```actionscript
package ui {
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlText;
  import stagescript.html.HtmlInput;
  import stagescript.html.HtmlButton;
  import stagescript.html.HtmlList;

  public class Placar extends HtmlSprite {
    public var titulo:HtmlText;
    public var campo:HtmlInput;
    public var salvar:HtmlButton;
    public var lista:HtmlList;

    public function Placar() {
      addEventListener(Event.ADDED_TO_STAGE, iniciar);
    }

    private function iniciar(e:Event):void {
      salvar.addEventListener(MouseEvent.CLICK, gravar);
    }

    private function gravar(e:MouseEvent):void {
      if (!campo.text) return;
      lista.addItem(campo.text);
      campo.text = "";
      titulo.textColor = 0xC0392B;
    }
  }
}
```

## Instâncias nomeadas

Como no palco do Flash, um descendente com `id` (ou `sts-name`) igual ao nome de uma variável é atribuído a ela.

- A variável tem de ser **declarada na classe**, sem prefixo `_` e sem valor inicial. Use `public`.
- Atenção: **toda** variável vazia (`null`) entra na busca, inclusive um `String` sem valor que coincida com um `id`.
- A busca é por largura entre os descendentes.
- **Não use no construtor**: ligue tudo em `Event.ADDED_TO_STAGE`.
- Elementos inseridos depois também são ligados.

## Propriedades de DisplayObject sobre CSS

`x`, `y`, `rotation`, `scaleX`, `scaleY` usam `translate`/`rotate`/`scale` (não apagam o seu `transform`). `alpha` é `opacity`; `visible` é `visibility` (o espaço continua ocupado); `mouseEnabled` é `pointer-events`. `x` e `y` são **deslocamentos** sobre o layout normal. Há também `style`, `addClass`, `removeClass`, `toggleClass`, `getAttribute`, `text`, `htmlText` e `data`.

## Criar, buscar e animar

```actionscript
package {
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  import stagescript.events.KeyboardEvent;
  import stagescript.html.Html;
  import stagescript.html.HtmlDocument;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlButton;

  public class Main extends HtmlDocument {
    private var bola:HtmlSprite;

    public function Main() {
      addEventListener(Event.ADDED_TO_STAGE, iniciar);
    }

    private function iniciar(e:Event):void {
      bola = Html.create("div", { className: "bola", text: "●" }) as HtmlSprite;
      addChild(bola);

      var botao:HtmlButton = Html.create("button", { label: "Parar" }) as HtmlButton;
      botao.addEventListener(MouseEvent.CLICK, parar);
      addChild(botao);

      for each (var p:* in Html.all("p")) p.alpha = 0.6;

      stage.addEventListener(KeyboardEvent.KEY_DOWN, tecla);
      addEventListener(Event.ENTER_FRAME, girar);
    }

    private function girar(e:Event):void { bola.rotation += 3; }
    private function parar(e:MouseEvent):void { removeEventListener(Event.ENTER_FRAME, girar); }
    private function tecla(e:KeyboardEvent):void { bola.x += e.keyCode == 39 ? 10 : 0; }
  }
}
```

## Eventos

Os eventos do DOM chegam como eventos AS3, com captura e bolha: `MouseEvent` (`CLICK`, `DOUBLE_CLICK`, `MOUSE_DOWN`, `ROLL_OVER`, `MOUSE_WHEEL`...), `KeyboardEvent`, `FocusEvent`, `Event.CHANGE` (nos campos de texto, a cada tecla), `Event.COMPLETE` e `IOErrorEvent` (imagem, vídeo), `Event.RESIZE` (no body), `ENTER_FRAME`, `ADDED_TO_STAGE`, `REMOVED_FROM_STAGE`. Qualquer outro nome (`"submit"`, `"sl-change"`) passa como `HtmlEvent`, com `detail` e `nativeEvent`. `preventDefault()` cancela a ação do navegador.

## Palco canvas e página juntos

Uma classe `.sts` de DOM e a do `<html-stage>` da mesma página compartilham classes e estáticos. O jeito simples de conversar é um `public static var current:Main;` na classe do palco (veja `demo/hello/`).

Próximo: [bibliotecas e frameworks](07-bibliotecas-e-frameworks.md).
