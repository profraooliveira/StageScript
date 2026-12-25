# StageScript

> **English summary:** StageScript compiles `.sts` files, written in an ActionScript 3-style syntax, to JavaScript that runs in an HTML page, with a 2D stage, 3D and the DOM as classes. It is meant for people who know that programming model and want to use it on today's web. See the [live demos](https://profraooliveira.github.io/StageScript/) and the [quick start guide](docs/guide/01-inicio-rapido.md) (in Portuguese, like the rest of this page).

Sintaxe no estilo ActionScript 3 na página HTML. Você escreve `.sts` com a sintaxe do AS3, referencia na página como fazia com um SWF, e ele é compilado para JavaScript (sobre o compilador do TypeScript).

[Demos ao vivo](https://profraooliveira.github.io/StageScript/)

![Cena 3D em stagescript.scene3d, com botões HTML que mudam a cor e a suspensão do carro](docs/img/cena3d.png)

- **Palco 2D** em canvas: `Sprite`, `MovieClip`, eventos, `TextField`, `BitmapData`, som.
- **3D** com a API Stage3D (AGAL sobre WebGL).
- **HTML como classes**: elementos viram objetos, com instâncias nomeadas.
- **Bibliotecas JS/TS e de UI** usadas de dentro do `.sts`.
- **React** nos dois sentidos ([guia](docs/guide/10-react.md)).
- **Cena 3D** com o pacote `stagescript.scene3d`: geometrias, materiais, câmera em órbita e modelos glTF.

## Por que existe

Quem aprendeu a programar com a sintaxe do ActionScript 3 aprendeu também um modelo de palco: objetos com tipos, lista de exibição, eventos e quadros. O Flash Player saiu dos navegadores, mas esse jeito de organizar um programa continua claro e útil. O StageScript existe para usá-lo numa página HTML de hoje, sem plugin, gerando JavaScript comum. O nome junta o palco (`Stage`) ao “Script” das linguagens de script.

Inspirado no ActionScript 3 e no palco do Flash. Não é a primeira forma de trazer essa experiência para a web: o Apache Royale e o Jangaroo compilam AS3 para JavaScript, e o OpenFL oferece a API do Flash a partir do Haxe. A escolha aqui foi apoiar tudo no compilador do TypeScript e compilar o seu código na própria página, sem que você precise de uma etapa de build para ele. O runtime é construído uma vez, com `npm run build`.

## Início rápido (5 minutos)

Requer Node 22.12 ou mais novo.

```bash
git clone https://github.com/profraooliveira/StageScript.git
cd StageScript
npm install && npm run build
mkdir ola
```

`ola/index.html` (palco como componente):

```html
<!doctype html>
<meta charset="utf-8">
<html-stage src="Main.sts" width="640" height="360"></html-stage>
<script src="../dist/stagescript.browser.js"></script>
```

ou, ocupando a página inteira, troque a linha do `<html-stage>` por:

```html
<script type="text/stagescript" src="Main.sts" data-target="page"></script>
```

`ola/Main.sts`, um [roteiro](docs/guide/02-linguagem.md#roteiro) (sem `package`, sem classe e sem `import`):

```actionscript Main
var texto:TextField = new TextField();
var cliques:int;

texto.text = "Clique no palco";
texto.width = 300;
addChild(texto);
stage.addEventListener(MouseEvent.CLICK, onClick);

function onClick(e:MouseEvent):void {
  cliques++;
  texto.text = "Cliques: " + cliques;
}
```

O mesmo programa com classe, que é o recomendado para projetos maiores:

```actionscript
package {
  import stagescript.display.Sprite;
  import stagescript.events.MouseEvent;
  import stagescript.text.TextField;

  public class Main extends Sprite {
    private var texto:TextField = new TextField();
    private var cliques:int;

    public function Main() {
      texto.text = "Clique no palco";
      texto.width = 300;
      addChild(texto);
      stage.addEventListener(MouseEvent.CLICK, onClick);
    }

    private function onClick(e:MouseEvent):void {
      cliques++;
      texto.text = "Cliques: " + cliques;
    }
  }
}
```

```bash
npm run server   # abra http://localhost:8080/ola/
```

O `npm run server` é um servidor de arquivos simples, em Node, que serve a pasta do projeto só para a sua máquina (atende apenas por `localhost` ou `127.0.0.1` e não segue links para fora da pasta). Ele existe porque o loader busca os `.sts` com `fetch`, e o navegador não permite isso abrindo o `index.html` direto do disco (`file://`). Outra porta: `npm run server -- --port 8081`. Qualquer outro servidor de arquivos estáticos também serve.

## Como a compilação funciona

O `.sts` não é interpretado: ele é **traduzido para JavaScript** antes de rodar, e o navegador executa só JavaScript. O StageScript não tem parser, verificador de tipos nem gerador de código próprios. Ele converte o seu fonte para TypeScript e deixa o compilador do TypeScript fazer o resto. O código fica em `src/compiler`.

1. **Preparação do texto.** Nomes qualificados no meio do código (`new stagescript.display.Sprite()`) viram um nome importado, e os nomes públicos de `stagescript.*` passam a valer sem `import`, com poucas exceções (as entradas `react` e `signalr`, `run`, `registerClass` e os nomes que o navegador já tem, como `setTimeout`; a [arquitetura](docs/architecture.md#o-compilador) lista todas).
2. **`.sts` → TypeScript, token a token** (`translate.ts`). O scanner do TypeScript lê o arquivo (o léxico das duas linguagens é quase o mesmo) e só o que difere é reescrito, sem mudar o número de linhas, para os erros apontarem a linha certa do seu arquivo:

   | No `.sts` | Vira |
   |---|---|
   | `package a.b { ... }` | o conteúdo, sem o invólucro (o pacote é a pasta) |
   | `import a.b.C;` | import de módulo ES (`a/b/C.sts` ou a classe do runtime) |
   | `public var x:int = 1;` | campo da classe |
   | `function Main()` com o nome da classe | `constructor()` |
   | `for each (var v:T in o)` | `for (const v of __values(o))` |
   | `Vector.<T>`, tipo `*` | `T[]`, `any` |
   | `a is T`, `a as T`, `trace(...)` | chamadas a funções auxiliares do runtime |

   Um arquivo sem `package` (o [roteiro](docs/guide/02-linguagem.md#roteiro)) é embrulhado numa classe com o nome do arquivo.
3. **Verificação de tipos.** O TypeScript monta um programa em memória com os fontes traduzidos mais as declarações do runtime. É daí que vêm os erros de tipo, como no modo estrito do AS3.
4. **Semântica do AS3, com a ajuda do verificador** (`scope.ts`, `privates.ts`, `transformers.ts`):
   - `this` implícito: `x += speed` vira `this.x += this.speed` quando `x` e `speed` são membros (inclusive herdados do runtime); estáticos recebem `Classe.`.
   - `int` e `uint` coagem de verdade em declaração, atribuição, parâmetro e retorno (`| 0`, `>>> 0`), e cada tipo tem o seu valor padrão (`int` 0, `Number` NaN, objetos `null`).
   - Métodos já vêm vinculados à instância, então `addEventListener(Event.ENTER_FRAME, onFrame)` e o `removeEventListener` correspondente funcionam sem `bind`.
   - `private` é por classe: privados de mesmo nome na classe e na subclasse não se misturam.
5. **Emissão e empacotamento** (`bundle.ts`). O TypeScript emite o JavaScript, as anotações de tipo somem, e todos os módulos do projeto são juntados em **um** arquivo (módulo ES ou script comum), acompanhado do source map (o `stsc` só o grava com `--sourcemap`).

Há três momentos em que isso pode acontecer, sempre com o mesmo compilador:

| Onde | Como | Para quê |
|---|---|---|
| No navegador | `stagescript.browser.js` busca o `.sts` da página, pré-carrega os imports, compila e executa | começar sem etapa de build para o seu código (o runtime é construído uma vez, com `npm run build`); é o que o início rápido usa |
| Na linha de comando | `node bin/stsc.mjs Main.sts -o main.js` | publicar só o JavaScript, sem levar o compilador para a página |
| No bundler | plugin do Vite (`import Main from "./Main.sts"`) | projetos com TypeScript, React etc. |

Detalhes e opções em [Ferramentas](docs/guide/08-ferramentas.md); a organização do código está na [arquitetura](docs/architecture.md).

## Demos

Para ver sem instalar: [demos ao vivo](https://profraooliveira.github.io/StageScript/).

| Jogo | Palco com painel HTML |
|---|---|
| ![Jogo em que uma nave coleta cristais, com o placar em HTML](docs/img/jogo.png) | ![Palco 2D com uma bolinha e um contador de cliques, acima de um botão HTML](docs/img/palco-painel.png) |

Na sua máquina: depois de `npm run build`, com `npm run server` na raiz do projeto (a de React usa o Vite: `npx vite demo/react`):

| Demo | Mostra |
|---|---|
| `/demo/hello/` | palco 2D conversando com um painel HTML (em roteiro: `/demo/hello/roteiro.html`) |
| `/demo/ui/` | biblioteca de UI (Shoelace) usada a partir de `.sts` (precisa de internet) |
| `/demo/game/` | jogo |
| `/demo/cube3d/` | 3D (em roteiro: `/demo/cube3d/roteiro.html`) |
| `/demo/scene3d/` | cena 3D com `stagescript.scene3d`: materiais e órbita com o mouse |
| `demo/react/` | os três níveis de integração com o React |
| `demo/net/` | HTTP e WebSocket tipados: `npm run build` e `node demo/net/server.mjs` |
| `demo/smoke/`, `demo/movieclip/` | runtime em TypeScript: abra com `npm run dev` (Vite), não com `npm run server` |

`npm run pages` (depois do build) monta em `pages/` a versão estática publicada no GitHub Pages; as demos `net`, `smoke` e `movieclip` ficam de fora.

## Documentação

1. [Início rápido](docs/guide/01-inicio-rapido.md)
2. [A linguagem](docs/guide/02-linguagem.md): o que é igual, o que muda, o que não existe
3. [Palco 2D](docs/guide/03-palco-2d.md)
4. [MovieClip](docs/guide/04-movieclip.md)
5. [3D](docs/guide/05-3d.md)
6. [HTML e DOM](docs/guide/06-html-dom.md)
7. [Bibliotecas e frameworks](docs/guide/07-bibliotecas-e-frameworks.md)
8. [Ferramentas](docs/guide/08-ferramentas.md): `stsc`, config, loader, publicação
9. [Referência](docs/guide/09-referencia.md)
10. [React](docs/guide/10-react.md): palco e classes dentro do React, componentes React no `.sts`
11. [JSON tipado e HttpClient](docs/guide/11-json-e-http.md): respostas da API como instâncias das suas classes
12. [Tempo real](docs/guide/12-tempo-real.md): WebSocket e SignalR

Para quem vai ler o código, há uma visão da [arquitetura](docs/architecture.md).

## Estado do projeto

Versão 0.1.0, em desenvolvimento, não publicada no npm. A API pode mudar. Os exemplos `.sts` desta documentação são compilados pela suíte (`tests/k-docs.test.ts`). O projeto foi desenvolvido com assistência de IA (Claude Code), com desenho, direção e revisão do autor. Não há editor visual (FLA), e nem toda a API do Flash existe: veja as [limitações](docs/guide/09-referencia.md#limitações-conhecidas).

### Testes

736 testes (vitest), com cerca de 95% das linhas e mais de 84% dos ramos de `src/` e `bin/` cobertos. Para reproduzir, com o Node 22.12 ou mais novo:

```bash
npm install
npm run coverage   # roda a suíte, mostra a tabela e grava o relatório em coverage/
```

A medição não inclui `demo/` nem `scripts/`. Ficam descobertos, ou só parcialmente cobertos:

- o que depende de um navegador de verdade: os pixels desenhados em WebGL e no canvas, a reprodução de áudio e vídeo (os testes usam objetos falsos com o mesmo contrato) e a execução do módulo compilado dentro da página por `stagescript.browser.js` (`src/browser.ts`);
- o que só roda em outro processo, como o `stsc --watch` e os arquivos já empacotados em `dist/`: testes que os executam não entram na conta.

O teste do cliente SignalR contra um hub ASP.NET Core real só roda com o SDK do .NET instalado. Sem ele, o teste é pulado (com aviso no terminal) e o resultado é de 735 testes aprovados e 1 pulado, com os mesmos percentuais arredondados de cobertura. O restante do cliente SignalR é testado sem o .NET.

## Licença

[MIT](LICENSE). O build redistribui o compilador do TypeScript (Apache-2.0); veja os [avisos de terceiros](THIRD-PARTY-NOTICES.md).

## Marcas e independência

O StageScript é um projeto independente, sem vínculo, patrocínio ou endosso da Adobe. "ActionScript", "Flash" e "Adobe" são marcas de seus respectivos titulares e aparecem aqui apenas para descrever a compatibilidade de sintaxe e de API. O compilador e o runtime são implementações próprias, sem código do Flash Player nem de bibliotecas proprietárias, e a documentação é escrita com palavras próprias.
