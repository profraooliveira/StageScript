# React (`stagescript/react`)

O StageScript e o React podem se usar nos dois sentidos. Há três níveis; escolha o mais baixo que resolve.

| Você quer | Use | Estado |
|---|---|---|
| pôr um palco ou uma classe `.sts` numa aplicação React | [nível 1](#nível-1-stagescript-dentro-do-react): `StsStage`, `Sts`, `useStsEvent` | estável dentro da versão 0.1 |
| usar um componente React como um objeto, de dentro do `.sts` | [nível 2](#nível-2-componentes-react-como-objetos): `ReactComponent` | estável dentro da versão 0.1 |
| escrever o próprio componente React como uma classe AS3 | [nível 3](#nível-3-experimental-classes-que-são-componentes): `Component` | **experimental** |

**Só cliente.** Nada aqui funciona em Server Components nem em SSR (renderização no servidor). Em frameworks como o Next.js, use apenas em componentes de cliente carregados sem SSR.

Testado com React 19 (testes em `happy-dom` e a demo em Chromium). O `package.json` aceita React 18 em diante, mas o React 18 **não foi testado**.

## Instalação

Um projeto Vite com React, mais o plugin de [ferramentas](08-ferramentas.md):

```bash
npm install ../StageScript react react-dom
```

```ts
// vite.config.ts
import { defineConfig } from "vite";
import stagescript from "stagescript/vite";

export default defineConfig({
  plugins: [stagescript()],
  resolve: { dedupe: ["react", "react-dom"] },
});
```

O `dedupe` é necessário porque a instalação por caminho local traz uma segunda cópia do React (a de `StageScript/node_modules`), que quebra o build de produção: a página abre em branco.

No `tsconfig.json`: `"types": ["stagescript/sts"]`.

Os exemplos com `stagescript.react.*` são para Vite (ou `stsc` mais um empacotador). O loader de página (`<html-stage>`, `<script type="text/stagescript">`) **não** foi preparado nem testado com o React.

Uma demo com os três níveis está em `demo/react/` (`npm run build`, depois `npx vite demo/react`).

## Nível 1: StageScript dentro do React

### Palco: `StsStage`

```actionscript
package {
  import stagescript.display.Sprite;
  import stagescript.events.Event;

  public class Palco extends Sprite {
    private var bola:Sprite = new Sprite();

    public function Palco() {
      bola.graphics.beginFill(0x2ED3B7);
      bola.graphics.drawCircle(0, 40, 20);
      addChild(bola);
      addEventListener(Event.ENTER_FRAME, mover);
      addEventListener(Event.REMOVED_FROM_STAGE, parar);
    }

    public function reiniciar():void { bola.x = 0; }

    private function mover(e:Event):void {
      bola.x += 4;
      if (bola.x > 300) {
        bola.x = 0;
        dispatchEvent(new Event("volta"));
      }
    }

    private function parar(e:Event):void { removeEventListener(Event.ENTER_FRAME, mover); }
  }
}
```

```tsx
import { useState } from "react";
import { StsStage, useStsEvent } from "stagescript/react";
import Palco from "./Palco.sts";

export function Jogo() {
  const [palco, setPalco] = useState<any>(null);
  const [voltas, setVoltas] = useState(0);
  useStsEvent(palco, "volta", () => setVoltas(voltas + 1));

  return (
    <>
      <StsStage documentClass={Palco} width={320} height={80} frameRate={60}
        onReady={(_stage, root) => setPalco(root)} />
      <button onClick={() => palco.reiniciar()}>Reiniciar</button>
      Voltas: {voltas}
    </>
  );
}
```

Props: `documentClass`, `width` (550), `height` (400), `frameRate`, `backgroundColor`, `onReady(stage, root)`, `className`, `style`.

- Trocar `documentClass`, `width` ou `height` **recria** o palco (perde o estado). `frameRate` e `backgroundColor` mudam o palco existente.
- Ao desmontar, o palco despacha `REMOVED_FROM_STAGE`, para o laço e solta os listeners do DOM. `Timer`, `setInterval` e listeners que a sua classe pôs **em outros objetos** são seus: desfaça em `REMOVED_FROM_STAGE`.
- Em `StrictMode` (desenvolvimento) o React monta duas vezes: `onReady` é chamado duas vezes e o primeiro palco é descartado.

### Elementos da página: `Sts` e `useStsObject`

É o equivalente ao atributo `sts-class`: o nó é criado pelo React e o objeto é da classe. Descendentes com `id` (ou `sts-name`) preenchem as [instâncias nomeadas](06-html-dom.md#instâncias-nomeadas).

```actionscript
package {
  import stagescript.events.Event;
  import stagescript.events.MouseEvent;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlText;

  public class Placar extends HtmlSprite {
    public var titulo:HtmlText;

    public function Placar() {
      addEventListener(Event.ADDED_TO_STAGE, iniciar);
    }

    private function iniciar(e:Event):void {
      titulo.addEventListener(MouseEvent.CLICK, destacar);
    }

    private function destacar(e:MouseEvent):void { titulo.textColor = 0xC0392B; }
  }
}
```

```tsx
import { useRef } from "react";
import { Sts, useStsObject } from "stagescript/react";
import Placar from "./Placar.sts";

export function Tela() {
  const placar = useRef<any>(null); // a instância
  return (
    <Sts as="section" stsClass={Placar} ref={placar} className="placar">
      <h2 id="titulo">Placar</h2>
    </Sts>
  );
}

export function TelaComHook() {
  const [ref, placar] = useStsObject(Placar); // placar é null até montar
  return (
    <section ref={ref}>
      <h2 id="titulo">Placar</h2>
    </section>
  );
}
```

`ADDED_TO_STAGE` sai quando o nó monta e `REMOVED_FROM_STAGE` quando desmonta (ainda conectado). Em `StrictMode` a sequência é entra, sai, entra, com **instâncias novas**: por isso o que a classe criar em `ADDED_TO_STAGE` ela deve desfazer em `REMOVED_FROM_STAGE`. `useStsObject(Classe, deps)` cria outra instância quando `deps` muda.

Ao descartar uma instância, o `ReactComponent` que ela acrescentou à própria árvore sai da página junto, então não fica duplicado. Os demais filhos criados pela classe (`new HtmlText()` e afins) **não** são retirados sozinhos: crie-os em `ADDED_TO_STAGE` e remova-os em `REMOVED_FROM_STAGE`, ou em `StrictMode` eles aparecem duas vezes.

### Ouvir eventos: `useStsEvent(alvo, tipo, listener)`

`alvo` pode ser o objeto ou um `ref` para ele. O listener chamado é sempre o do último render (sem closure desatualizada) e é removido ao desmontar. A inscrição acontece **depois** da montagem: eventos despachados durante ela (como `ADDED_TO_STAGE`) não são vistos; trate-os dentro da classe.

## A regra de posse

Numa árvore controlada pelo React, **o que o React criou só o React move, remove ou troca**. A classe `.sts` pode:

- ler, estilizar (`x`, `alpha`, `addClass`, `style`, atributos) e ouvir eventos de qualquer nó;
- criar e gerenciar filhos **seus** dentro de um nó **folha**, isto é, um nó em que o React não renderiza filho nenhum (`<div id="area" />`).

`addChild`, `removeChild`, reordenar, `text =`, `htmlText =`, `appendText` e os métodos de itens de `select`/lista fora disso lançam `ReactOwnershipError`, com a mensagem começando em `Regra de posse:`.

```tsx
<Sts stsClass={Mural}>
  <h2 id="titulo">Avisos</h2> {/* do React: a classe não troca o texto */}
  <div id="area" />          {/* cedido à classe */}
</Sts>
```

```actionscript
package {
  import stagescript.events.Event;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlText;

  public class Mural extends HtmlSprite {
    public var area:HtmlSprite;
    private var aviso:HtmlText;

    public function Mural() {
      addEventListener(Event.ADDED_TO_STAGE, entrar);
      addEventListener(Event.REMOVED_FROM_STAGE, sair);
    }

    private function entrar(e:Event):void {
      aviso = new HtmlText();
      aviso.text = "Criado pela classe";
      area.addChild(aviso);
    }

    private function sair(e:Event):void { area.removeChild(aviso); }
  }
}
```

A regra é imposta pelos métodos do StageScript. Chamadas diretas ao DOM (`element.appendChild`, `element.innerHTML`) **não são interceptadas** e podem quebrar o React. Para reconhecer os nós do React usamos marcas internas do `react-dom` (`__reactFiber$…`), que não são API pública: uma versão futura do React pode exigir ajuste.

## Nível 2: componentes React como objetos

`ReactComponent` é um `HtmlSprite` que monta um componente React no próprio `div`.

```tsx
// Lista.tsx
export function Lista({ itens, onSelect }: { itens: string[]; onSelect?: (nome: string) => void }) {
  return <ul>{itens.map((i) => <li key={i} onClick={() => onSelect?.(i)}>{i}</li>)}</ul>;
}
```

```actionscript
package {
  import stagescript.events.Event;
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlEvent;
  import stagescript.react.ReactComponent;
  import { Lista } from "./Lista";

  public class Menu extends HtmlSprite {
    private var lista:ReactComponent;

    public function Menu() {
      addEventListener(Event.ADDED_TO_STAGE, entrar);
      addEventListener(Event.REMOVED_FROM_STAGE, sair);
    }

    private function entrar(e:Event):void {
      lista = new ReactComponent(Lista, { itens: ["novo", "abrir"] });
      lista.addEventListener("onSelect", escolher);
      addChild(lista);
    }

    private function sair(e:Event):void { lista.dispose(); }

    private function escolher(e:HtmlEvent):void {
      lista.props.itens = [e.detail[0]]; // e.detail = argumentos do callback
    }
  }
}
```

- `props.x = v`, `delete props.x`, `props = {...}` e `setProps({...})` re-renderizam, todos juntos, no próximo microtask. A mutação (`props.itens.push(x)`) não é vista: atribua de novo.
- `addEventListener("onAlgo", f)` entrega ao componente a prop `onAlgo`, **se você não definiu uma**. `detail` é a lista dos argumentos; o retorno do listener é ignorado.
- Monta ao entrar no palco e desmonta ao sair ou em `dispose()`; a desmontagem é adiada um microtask, então mover o objeto entre pais preserva o estado.
- É uma **raiz React separada**: o componente não enxerga os contextos (tema, router, store) da aplicação. Passe o que precisar por props ou envolva-o num componente que crie os próprios provedores.
- Dentro dele vale a regra de posse.
- `import` por pacote ou caminho relativo funciona. Os de caminho relativo são `any` para o compilador do `.sts`: props erradas não são apontadas.
- Importe cada classe de `stagescript.react` pelo nome (não há `stagescript.react.*`).

### Sobre um palco canvas

`objeto.overlay(stage, x, y)` sobrepõe o componente ao canvas, com `x`/`y` em pixels CSS a partir do canto. Funciona com o palco do `StsStage` (o componente sai junto com o palco). A posição não acompanha redimensionamento nem a escala do palco, e o canvas precisa estar num nó que o React deixe para o StageScript.

## Nível 3 (experimental): classes que são componentes

> **Experimental.** A forma desta API pode mudar ou ser retirada. Use em telas pequenas até ela se provar.

Uma classe que estende `stagescript.react.Component` **é** um `React.Component`:

```actionscript
package {
  import stagescript.react.Component;

  public class Contador extends Component {
    public var passo:int = 1;   // prop
    private var total:int;      // estado

    private function somar():void { total += passo; }

    override public function render():* {
      return <p>
        <button onClick={somar}>Somar {passo}</button>
        Total: {total}
      </p>;
    }
  }
}
```

```tsx
import Contador from "./Contador.sts";

export const Tela = () => <Contador passo={2} />;
```

### O que ele faz por você

O mesmo componente com hooks:

```tsx
import { useState } from "react";

export function Contador({ passo = 1 }: { passo?: number }) {
  const [total, setTotal] = useState(0);
  const somar = () => setTotal((t) => t + passo);
  return (
    <p>
      <button onClick={somar}>Somar {passo}</button>
      Total: {total}
    </p>
  );
}
```

| No `.sts` | Com hooks |
|---|---|
| `public var passo:int = 1` | parâmetro com valor padrão e o tipo das props |
| `private var total:int` | `const [total, setTotal] = useState(0)` |
| `total += passo`, `total++` | `setTotal((t) => t + passo)` |
| `somar` já vem vinculado, sem closure velha | `useCallback`, dependências, `useRef` |
| `ADDED_TO_STAGE` / `REMOVED_FROM_STAGE` | `useEffect` e sua limpeza |
| `override protected function update(prevProps)` | `useEffect` com dependências |

### Como funciona

- **Props:** campos `public`. Antes de cada render recebem o que o React passou; sem prop, voltam ao valor inicial. Atribuir a um campo `public` dentro da classe é perdido no próximo render.
- **No construtor as props ainda não chegaram** (os campos têm o valor inicial). Leia-as em `render()`, `ADDED_TO_STAGE` ou `update()`.
- **Estado:** todos os outros campos de instância (`private`, `protected`, `internal`), menos `const` e `static`. Uma atribuição que muda o valor agenda um render; várias no mesmo turno viram um só. Atribuir **durante** o `render()` não agenda outro.
- **Ciclo de vida:** `ADDED_TO_STAGE` depois de montar, `REMOVED_FROM_STAGE` ao desmontar (em `StrictMode`: entra, sai, entra). `update(prevProps)` roda depois de cada render; logo após montar `prevProps` é `null`. Atribuir ali um valor sempre novo (`x = []`) entra em laço.
- **Eventos AS3:** o componente tem `addEventListener` e `dispatchEvent`; de fora, use um `ref` e `useStsEvent`. Para avisar o pai, um `public var aoMudar:Function` costuma ser mais simples.

### Marcação

Os literais XML do ActionScript 3 viram JSX: `{}` leva código AS3, `className` em vez de `class`, `<>...</>` para fragmentos, `key` nas listas. **Não é E4X**: a expressão produz um elemento React, não um `XML` consultável. Um `.sts` com marcação passa a depender de `stagescript/react`. Comparações (`a < b`), `Vector.<T>` e genéricos continuam como antes; a asserção de tipo `<T>valor` do TypeScript pode ser confundida com marcação, use `valor as T`.

```actionscript
package {
  import stagescript.react.Component;

  public class Compras extends Component {
    private var itens:Vector.<String> = new Vector.<String>();
    private var texto:String = "";

    private function digitar(e:*):void { texto = e.target.value; }

    private function adicionar():void {
      itens.push(texto); // mutação: sozinha não re-renderiza...
      texto = "";        // ...mas esta atribuição sim
    }

    override public function render():* {
      return <>
        <input value={texto} onChange={digitar}/>
        <button onClick={adicionar}>Adicionar</button>
        <ul>{itens.map(function(item:String, i:int):* { return <li key={i}>{item}</li>; })}</ul>
      </>;
    }
  }
}
```

### Tipos no TSX

Com `stagescript/sts`, `import X from "./X.sts"` é `any`. Para checar as props, gere a declaração ao lado do arquivo e ligue `"allowArbitraryExtensions": true` no `tsconfig.json`:

```bash
npx stsc src/Contador.sts --sts-types   # cria src/Contador.d.sts.ts
```

A declaração **não se atualiza sozinha**: rode de novo quando os campos `public` mudarem.

## Limites

- **Mutação profunda não é detectada** (nível 3 e `props` do nível 2): `array.push`, `objeto.campo = x`, `vetor[0] = y`. Atribua um valor novo ao campo ou chame `invalidate()`.
- **Hooks não funcionam dentro da classe.** Um componente de classe não pode chamar `useState`, `useContext`, `useRouter` etc., e não há ponte. Contorne com um componente de função que chama o hook e passa o resultado como prop:

  ```tsx
  function ContadorComTema() {
    const tema = useTema();
    return <Painel tema={tema} />; // `public var tema:*;` no .sts
  }
  ```

- **Nomes reservados** num componente: `props`, `state`, `context`, `refs`, `updater` (erro de compilação). Evite também nomes de métodos do React (`setState`, `forceUpdate`, `componentDidMount`…).
- **Só campos viram props**; `get`/`set` públicos, não.
- **Cada `.sts` importado pelo TypeScript é compilado com as suas dependências.** Se dois `.sts` importados separadamente usam a mesma classe, cada um leva a própria cópia: estáticos não são compartilhados e `is` entre elas falha. Reúna o que precisa compartilhar sob um mesmo arquivo de entrada.
- Salvar um `.sts` recarrega a página inteira (não há Fast Refresh).
- Só cliente (sem SSR nem Server Components).
