# Bibliotecas e frameworks

## Importar um pacote JS/TS

No estilo ES (como no TypeScript) ou no estilo AS3 (por um mapa de pacotes):

```actionscript
package {
  import stagescript.display.Sprite;
  import { startCase } from "lodash";   // estilo ES
  import three.Vector3;                 // estilo AS3: import { Vector3 } from "three"
  import three.MathUtils;

  public class Main extends Sprite {
    public function Main() {
      var v:Vector3 = new Vector3(1, 2, 3);
      trace(startCase("olá mundo"), v.length(), MathUtils.clamp(12, 0, 10));
    }
  }
}
```

O mapa de pacotes diz para qual módulo cada pacote AS3 aponta:

| Onde | Como |
|---|---|
| Página (loader) | nomes do importmap viram pacotes sozinhos; extras em `sts-packages` ou `sts.config.json` |
| `stsc` e Vite | `packages` no `sts.config.json` (ou nas opções do plugin) |

```json
{
  "packages": { "three": "three", "react.dom": "react-dom", "confete": { "module": "canvas-confetti", "default": true } },
  "globals": { "three": "THREE" }
}
```

`default: true` usa o export padrão. `globals` só é usado no formato `iife`: diz em qual variável global o módulo está.

Na página, o navegador acha o módulo pelo importmap:

```html
<script type="importmap">
  { "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.180.0/+esm",
    "lodash": "https://cdn.jsdelivr.net/npm/lodash-es@4.17.21/+esm"
  } }
</script>
```

**Tipos:** no navegador, pacotes externos não têm tipos: viram `any`, com um aviso no console. Com `stsc` ou Vite, os `.d.ts` de `node_modules` valem e há checagem de tipos.

## Estender uma classe de biblioteca

```actionscript
package {
  import three.Mesh;
  import three.BoxGeometry;
  import three.MeshNormalMaterial;

  public class Caixa extends Mesh {
    public var giro:Number = 0.01;

    public function Caixa() {
      super(new BoxGeometry(1, 1, 1), new MeshNormalMaterial());
    }

    public function passo():void {
      this.rotation.y += giro; // `this.` obrigatório: veja abaixo
    }
  }
}
```

**`this.` em classe de biblioteca sem tipos.** No navegador (e sempre que o pacote não tem `.d.ts`), o compilador não sabe o que a superclasse tem: escreva `this.rotation`, `this.position`. Sem isso o erro é `Cannot find name 'rotation'`. Com tipos (`stsc`/Vite com o pacote instalado) o `this.` implícito funciona.

## Usar uma biblioteca de UI (web components)

Todo elemento com hífen vira um `HtmlComponent`:

| Membro | Para quê |
|---|---|
| `ready` | Promise: a biblioteca já definiu o elemento |
| `call("metodo", ...args)` | chamar método do componente |
| `get("prop")` / `set("prop", v)` | ler e escrever propriedades |
| `native` | o elemento em si |
| `addEventListener("nome-do-evento", f)` | eventos da biblioteca (`e.detail`, `e.nativeEvent`) |

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@shoelace-style/shoelace@2.20.1/cdn/themes/light.css">
<script type="module" src="https://cdn.jsdelivr.net/npm/@shoelace-style/shoelace@2.20.1/cdn/shoelace-autoloader.js"></script>

<sl-rating id="nota"></sl-rating>
<sl-drawer id="gaveta" label="Obrigado!" sts-class="ui.Gaveta"></sl-drawer>

<script type="text/stagescript" src="Main.sts" data-target="page"></script>
<script src="../dist/stagescript.browser.js"></script>
```

```actionscript
package {
  import stagescript.events.Event;
  import stagescript.html.HtmlDocument;
  import stagescript.html.HtmlComponent;
  import stagescript.html.HtmlEvent;
  import ui.Gaveta;

  public class Main extends HtmlDocument {
    public var nota:HtmlComponent;
    public var gaveta:Gaveta;

    public function Main() {
      addEventListener(Event.ADDED_TO_STAGE, iniciar);
    }

    private function iniciar(e:Event):void {
      Promise.all([nota.ready, gaveta.ready]).then(ligar);
    }

    private function ligar():void {
      nota.addEventListener("sl-change", avaliou);
    }

    private function avaliou(e:HtmlEvent):void {
      gaveta.abrir("Nota " + nota.get("value"));
    }
  }
}
```

```actionscript
package ui {
  import stagescript.html.HtmlComponent;

  public class Gaveta extends HtmlComponent {
    public function abrir(titulo:String):void {
      set("label", titulo);
      call("show");
    }
  }
}
```

A classe própria é ligada por `sts-class` ou `Html.map("sl-alert", Aviso)`. Espere `ready` antes de `call`. Exemplo completo e testado no navegador: `demo/ui/`.

## `.sts` dentro de um projeto React, Vue ou TypeScript (Vite)

O pacote não está publicado no npm; instale pela pasta, depois do `npm run build`:

```bash
npm install ../StageScript
```

`vite.config.ts`:

```ts
import { defineConfig } from "vite";
import stagescript from "stagescript/vite";

export default defineConfig({
  plugins: [stagescript()],
  resolve: { dedupe: ["react", "react-dom"] },
});
```

Em projeto com React, mantenha o `dedupe`: a instalação por caminho local traz uma segunda cópia do React (a de `StageScript/node_modules`), que quebra o build de produção.

Para o TypeScript aceitar `import` de `.sts`, no `tsconfig.json`: `"types": ["stagescript/sts"]`.

Num componente React, o caminho recomendado é o pacote `stagescript/react` (`StsStage`, `Sts`, `useStsEvent`, componentes React como objetos e, em caráter experimental, classes `.sts` que são componentes): veja o **[guia do React](10-react.md)**. Sem ele, dá para ligar o palco à mão:

```tsx
import { useEffect, useRef } from "react";
import { run } from "stagescript";
import Main from "./Main.sts";

export function Jogo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const app = run(Main, canvas.current!, { width: 640, height: 360, frameRate: 60 });
    return () => app.stop();
  }, []);
  return <canvas ref={canvas} width={640} height={360} />;
}
```

`import Main from "./Main.sts"` é tipado de forma genérica (`any`). Para tipos das suas classes, gere com `stsc Main.sts -o main.js --declarations`. O plugin Vite e o `stagescript/react` têm testes automatizados, e há uma demo React em `demo/react/`; com Vue não há teste.

Próximo: [ferramentas](08-ferramentas.md).
