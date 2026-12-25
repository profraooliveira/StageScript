# A linguagem

`.sts` é AS3 traduzido para TypeScript e compilado pelo próprio compilador do TypeScript. Você ganha checagem de tipos, com erro apontando a linha do `.sts`.

## Roteiro

Um arquivo **sem `package`** é um roteiro: o programa escrito direto, como o código na linha do tempo do Flash. Ele compila como uma classe pública com o nome do arquivo, que estende `Sprite`.

```actionscript Jogo
var bola:Sprite = new Sprite();
bola.graphics.beginFill(0xff0000);
bola.graphics.drawCircle(0, 0, 20);
addChild(bola);

addEventListener(Event.ENTER_FRAME, onFrame);

function onFrame(e:Event):void { bola.x += 2; }
```

- As instruções soltas rodam **uma vez**, na ordem do texto, quando a instância **entra no palco**: `stage`, `stage.stageWidth` e `root` já valem.
- `var`, `let` e `const` soltos são campos, visíveis em todas as funções do arquivo. O valor inicial é atribuído quando a execução chega à linha.
- `function` solta é método: já vinculado, e pode ser chamada antes de onde está escrita. Para sobrescrever um método da base, `override function`.
- `this` é a instância; `addChild`, `graphics`, `x`, `stage` e os demais membros herdados dispensam prefixo.
- `await` vale nas instruções soltas. O que vem depois roda quando a promessa resolve; um erro sem tratamento aparece no console (não no painel de erros).
- Outro código cria um roteiro como qualquer `Sprite`: `addChild(new Fase1())`.
- O roteiro usa as classes do projeto e aceita `import`, sempre antes da primeira instrução.

Para mudar a base, a primeira linha útil é `extends Tipo;` (um objeto de exibição do runtime ou uma classe sua). Com `HtmlSprite`, os campos são ligados aos elementos pelo nome:

```actionscript Painel
extends HtmlSprite;

var titulo:HtmlText;
titulo.text = "pronto";
```

### O que um roteiro não tem

- `class`, `interface`, `type` e `enum`: declare em arquivo próprio.
- `public`, `private`, `static`, `get`/`set`, metadados, `implements` e construtor com parâmetros: envolva o arquivo em `package { }`.
- Componente React como base: é preciso uma classe.
- Desestruturação no topo (`var {a, b} = x`): só dentro de função.
- Um nome que a base já tem (`var width`, `var name`, `function startDrag`) é erro: atribua sem `var`, use `override function` ou outro nome.
- O nome do arquivo tem de servir de nome de classe (`fase-1.sts` e `class.sts` não servem); prefira inicial maiúscula. A caixa não é alterada.

### Cuidados

- Um roteiro que nunca é adicionado ao palco não roda.
- Um valor atribuído por fora antes de ele entrar no palco é substituído pelo valor inicial: `var nivel:int = 1;` volta a 1. Sem valor inicial (`var vidas:int;`), fica o que veio de fora.
- Um `var` declarado dentro de um bloco (`for (var i...)`) não atravessa uma `var` ou `function` solta: declare-o fora do bloco.
- Diferença para a linha do tempo do Flash: o roteiro roda uma vez por instância, não a cada passagem pelo quadro 1, e sair e voltar ao palco não o repete.
- Como em JavaScript, uma linha que começa com `[` ou `(` continua a anterior quando ela não termina em `;`. No roteiro, termine as linhas com `;`.
- Se o roteiro da base usa `await`, o que o filho faz **não espera**: as instruções dele rodam enquanto as da base ainda estão pendentes.
- Todo arquivo sem `package` é roteiro. `class` num arquivo sem `package` é erro: envolva a classe em `package { }`.

## Imports implícitos

Em qualquer arquivo (roteiro ou classe), os nomes públicos de `stagescript.*` valem sem `import`. O que você não usa não entra no bundle. `import` explícito continua válido.

- **O projeto vence:** se você tem um `Timer.sts` (no mesmo pacote, num curinga importado ou na raiz), `Timer` é o seu. O do runtime continua em `stagescript.utils.Timer` ou por `import` explícito. No **loader do navegador**, uma classe sua com nome igual a um do runtime precisa de `import` ou de `sts-sources`: ele não sai buscando arquivos com esses nomes.
- **Exigem `import`:** `stagescript.react.*` e `stagescript.net.SignalRClient` (quem não usa não paga por eles).
- O runtime não exporta dois nomes curtos iguais, então não há ambiguidade entre pacotes.

Alguns nomes também existem no navegador:

| Sem `import` | É o |
|---|---|
| `Event`, `MouseEvent`, `KeyboardEvent`, `FocusEvent`, `ProgressEvent`, `ErrorEvent`, `TextEvent` | do **runtime**; o do navegador é `window.Event` etc. |
| `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` | do **navegador**; o do runtime é `import stagescript.utils.setTimeout;` |
| `ImageDecoder` | do **navegador**; o tipo da cena 3D é `import stagescript.scene3d.ImageDecoder;` |

Também não são implícitos `run` e `registerClass`. Sem `import`, `Event` é o do runtime: para um evento do navegador, como em `document.dispatchEvent`, escreva `new window.Event("x")`. Na anotação de tipo, escreva `e:globalThis.Event` (`window.Event` não vale como tipo).

## Igual ao AS3

`package`, `import`, `class`, `interface`, `extends`, `implements`, `override`, `final`, `dynamic`, `public`/`private`/`protected`/`internal`, `static`, `const`, `get`/`set`, parâmetros padrão, `...rest`, `for each`, `for in`, `is`, `as`, `int`, `uint`, `Vector.<T>`, `Dictionary`, `trace`, `getTimer`, `try/catch/finally`, `this` implícito e métodos já vinculados (pode passar `onClick` direto ao `addEventListener` e removê-lo depois).

```actionscript
package {
  import stagescript.display.Sprite;
  import stagescript.utils.Dictionary;
  import jogo.IAtacante;
  import jogo.Orc;

  public class Main extends Sprite {
    public function Main() {
      var tropa:Vector.<Orc> = new Vector.<Orc>();
      tropa.push(new Orc("Gor"), new Orc("Mog", 80));

      var vida:Dictionary = new Dictionary();
      for each (var orc:Orc in tropa) {
        vida[orc] = orc.forca;
        if (orc is IAtacante) trace(orc.atacar(1, 2, 3));
      }

      var talvez:Sprite = tropa[0] as Sprite; // null se não for um Sprite
      var n:int = 7.9;                        // 7
      trace(talvez, n, vida[tropa[1]]);
    }
  }
}
```

```actionscript
package jogo {
  public interface IAtacante {
    function atacar(...golpes):int;
  }
}
```

```actionscript
package jogo {
  public class Orc implements IAtacante {
    public static var total:int;
    private var _nome:String;
    private var _forca:uint;

    public function Orc(nome:String, forca:uint = 50) {
      _nome = nome;
      _forca = forca;
      total++;
    }

    public function get forca():uint { return _forca; }
    public function get nome():String { return _nome; }

    public function atacar(...golpes):int {
      var soma:int = 0;
      for each (var g:int in golpes) soma += g * forca;
      return soma;
    }
  }
}
```

## Diferenças

- **Um arquivo por classe pública**, com o mesmo nome e na pasta do `package` (`jogo.Orc` → `jogo/Orc.sts`). Classes do mesmo pacote e [as do runtime](#imports-implícitos) dispensam `import`.
- **Os pacotes da API chamam-se `stagescript.*`** (`stagescript.display.Sprite`, `stagescript.html.HtmlSprite`, `stagescript.scene3d.View3D`…) e vêm do runtime. Os nomes de pacote do AS3 original não resolvem: o erro de compilação indica o `import` equivalente.
- **Sintaxe do TypeScript também vale**: arrow functions, template strings, `async`/`await`, genéricos e `import { X } from "lib"`.
- **Globais do navegador** (`window`, `document`, `console`, `JSON`, `Promise`, `fetch`) funcionam direto.
- **Metadados** como `[SWF]`, `[Embed]` e `[Event]` são aceitos e **ignorados**: `[Embed]` não embute nada. Carregue arquivos com `Loader`, `Sound` ou `URLLoader`. A exceção são `[Json(...)]` e `[Transient]`, que controlam o [JSON tipado](11-json-e-http.md).
- **`async function f():Tipo`** escreve-se com o tipo do resultado, como `:void` ou `:Pedido`; o compilador o trata como `Promise<Tipo>`. Uma limitação: uma função anônima que começa uma linha **no corpo da classe** (num valor inicial de campo) é lida como método; deixe-a na mesma linha ou use um método.
- **Classes seladas são checadas**: `sprite.qualquerCoisa = 1` é erro de tipo. Use `dynamic class`, `Object` ou `*`.

## Não suportado

| Recurso do AS3 | O que acontece | Use |
|---|---|---|
| `with` | erro de compilação | a variável: `var g:Graphics = graphics;` |
| E4X (`obj.@id`, tipo `XML`) | erro de compilação | `JSON` ou `DOMParser` |
| literais XML (`<a/>`) como dados | viram [marcação React](10-react.md#marcação) (experimental), não `XML` | `JSON` ou `DOMParser` |
| `namespace`, `use namespace` | erro de compilação | `public`/`internal` |
| `describeType` | não existe | `getQualifiedClassName`, `getDefinitionByName` |
| `ByteArray` | não existe | `ArrayBuffer`, `DataView`, `Uint8Array` |
| `CONFIG::nome` | erro de sintaxe | `static const DEBUG:Boolean` |
| `ExternalInterface` | não existe (desnecessário) | chame o JavaScript direto |
| filtros (`BlurFilter`, `GlowFilter`…) | as classes não existem | CSS `filter` nos objetos `stagescript.html.*` |
| `System`, `Capabilities`, `Security`, `FileReference` | não existem | APIs do navegador |
| bibliotecas `fl.*` e `mx.*` | não existem | libs JS (para o AGAL: `import stagescript.utils3D.AGALMiniAssembler;`) |

Próximo: [palco 2D](03-palco-2d.md).
