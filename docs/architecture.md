# Arquitetura do StageScript

Este documento é para quem chega ao código e quer saber onde cada coisa mora e como as partes
se ligam. Para usar a linguagem, comece pelo [início rápido](guide/01-inicio-rapido.md).

## Visão geral

O StageScript tem duas partes:

- **Compilador** (`src/compiler`): traduz arquivos `.sts`, com sintaxe no estilo ActionScript 3,
  para JavaScript, usando a Compiler API do TypeScript.
- **Runtime** (o restante de `src`): as classes `stagescript.*` que o código gerado usa em tempo de
  execução (palco 2D, eventos, 3D, DOM, rede), escritas em TypeScript sobre APIs do navegador.

O compilador não faz parte do runtime, com duas exceções: `compiler/helpers.ts`, com as funções
que o código gerado chama, exportadas pelo runtime, e `compiler/extension.ts`, com a extensão
`.sts`, que o loader do navegador também importa. Uma página que recebe JavaScript já compilado leva
só o runtime; uma página que aponta direto para um `.sts` baixa também o compilador, sob demanda.

```
Main.sts ──► compilador (tradução + TypeScript) ──► um módulo JavaScript
                                                          │ importa
                                                          ▼
                                      runtime stagescript ──► canvas 2D, WebGL, DOM, fetch
```

## Mapa de `src/`

| Caminho | Conteúdo |
|---|---|
| `compiler/` | tradução de `.sts`, ajustes guiados pelos tipos, emissão e empacotamento |
| `tooling/` | `compileFromFs.ts`: o compilador alimentado pelo sistema de arquivos (Node) |
| `loader.ts` | carrega e executa os `.sts` referenciados na página |
| `run.ts` | cria o `Stage`, instancia a classe principal e inicia o laço de quadros |
| `index.ts` | API pública do runtime (o que `stagescript` exporta) |
| `browser.ts` | entrada de `stagescript.browser.js`: runtime mais loader |
| `browser-compiler.ts` | entrada de `stagescript.compiler.js`: compilador com o TypeScript embutido |
| `vite-plugin.ts` | plugin `stagescript/vite` |
| `sts-modules.d.ts` | declaração para o TypeScript aceitar `import` de arquivos `.sts` |
| `display/` | lista de exibição, `Stage`, `MovieClip` e linhas do tempo, `Stage3D` |
| `events/` | `EventDispatcher` e as classes de evento |
| `geom/` | pontos, retângulos, matrizes 2D e 3D, vetores |
| `text/` | `TextField` e `TextFormat` |
| `media/` | som |
| `ui/` | teclado e cursor |
| `utils/` | `Timer`, `getTimer`, reflexão e registro de classes |
| `errors/` | classes de erro |
| `display3D/` | `Context3D`, buffers, programas e texturas, sobre WebGL |
| `utils3D/` | `AGALMiniAssembler` e `PerspectiveMatrix3D` |
| `scene3d/` | cena 3D de alto nível: geometrias, materiais, câmera, glTF e OBJ |
| `html/` | elementos do DOM como classes (`stagescript.html.*`) |
| `net/` | `URLLoader`, `HttpClient`, JSON tipado, WebSocket, `SharedObject` |
| `signalr/` | entrada opcional `stagescript/signalr` |
| `react/` | entrada opcional `stagescript/react` |

Fora de `src/`: `bin/stsc.mjs` é a linha de comando; `scripts/` reúne o servidor local, a geração
dos tipos, a montagem das demos publicadas e as conferências no Chrome; `demo/` tem as demos; e
`tests/`, a suíte do Vitest.

## O compilador

A função central é `compileProject`, em `compiler/index.ts`. Ela não acessa disco nem rede:
recebe o nome do arquivo de entrada, uma função `readFile` síncrona e as declarações de tipo do
runtime, e devolve o código, os diagnósticos e a lista de arquivos. Quando há código, devolve
sempre o source map; o `.d.ts`, só com a opção `declarations`. Quem usa o source map é quem
chamou: o loader o embute no módulo que executa, o plugin do Vite o entrega ao Vite e o `stsc`
o grava apenas com `--sourcemap`. Por não depender do ambiente, o mesmo compilador roda no
navegador e no Node.

1. **Carga.** A partir do arquivo de entrada, lê as classes usadas, por `import`, nome qualificado
   (`qualified.ts`) ou nome no mesmo pacote ou na raiz do projeto. A maior parte dos nomes públicos
   de `stagescript.*` vale sem `import` (`implicit.ts`). Precisam de `import` as entradas opcionais
   (`stagescript.react.*` e `stagescript.net.SignalRClient`), `run`, `registerClass` e os nomes que o
   navegador já tem como globais (`setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` e
   `ImageDecoder`): sem `import`, vale o do navegador.
2. **Tradução** (`translate.ts`). O scanner do TypeScript separa o texto em tokens e só o que difere
   é reescrito (`package`, `import`, construtor, `for each`, `Vector.<T>`, `is`, `as`, `trace`...),
   preservando as linhas. Não há parser próprio.
3. **Roteiro** (`script.ts`). Um arquivo sem `package` vira uma classe com o nome do arquivo.
4. **Passadas com o verificador de tipos.** O programa TypeScript é montado em memória (`host.ts`)
   e o texto é ajustado em etapas: `this.` e `Classe.` implícitos e casts (`scope.ts`), `private`
   por classe quando há nomes em conflito (`privates.ts`), chaves de `Dictionary` (`scope.ts`) e as
   props das classes que são componentes React (`components.ts`). Cada reescrita guarda o
   mapeamento de posições (`rewriter.ts`), para os erros apontarem o arquivo original.
5. **Verificação de tipos.** Os diagnósticos do TypeScript viram erros do StageScript, menos os
   poucos que não são erro em AS3. `typeCheck: false` pula o relatório, mas os tipos continuam
   sendo usados nas passadas anteriores.
6. **JSON tipado** (`json.ts`). Para as classes que o programa decodifica ou codifica (as que
   chegam a `Json`, `HttpClient` e afins), e para as marcadas com `[Json]`, monta as tabelas de
   campos a partir dos tipos declarados.
7. **Emissão** (`transformers.ts`). Um transformer do `program.emit` aplica o que o TypeScript não
   tem: coerção de `int` e `uint`, valores padrão, métodos vinculados à instância, `is`/`as`.
   `helpers.ts` reúne as funções que o código gerado chama.
8. **Empacotamento** (`bundle.ts`). Os módulos emitidos são unidos num só, em formato ES ou IIFE,
   com source map composto (`sourcemap.ts`).

A extensão `.sts` é definida em `extension.ts`; só a declaração de tipos `sts-modules.d.ts` a
repete.

## O loader do navegador

`loader.ts` atende as tags `<html-stage src="Main.sts">` e
`<script type="text/stagescript" src="Main.sts">`, além das classes citadas em `sts-class`.

- `stagescript.compiler.js` e `stagescript-types.json` só são baixados quando há `.sts` para compilar.
- Como o `readFile` do compilador é síncrono, o loader compila "a seco", anota os arquivos pedidos,
  busca-os com `fetch` e repete até não faltar nenhum.
- O módulo gerado é executado a partir de uma URL de blob, ligado à mesma instância do runtime que
  já está na página.
- Erros de compilação vão para o console e para um painel na página (`sts-errors="false"` desliga).
- Um `src` terminado em `.js` (saída do `stsc`) é executado sem carregar o compilador.

Os atributos aceitos estão no cabeçalho de `loader.ts` e no guia de
[Ferramentas](guide/08-ferramentas.md).

## O runtime

**Exibição e quadros.** Cada `Stage` desenha num canvas 2D e tem o seu laço com
`requestAnimationFrame`, limitado pelo `frameRate`. A cada quadro ele avança a árvore (scripts de
quadro dos `MovieClip`), dispara `ENTER_FRAME`, `EXIT_FRAME` e, se pedido com `invalidate()`,
`RENDER`, e então desenha. Os módulos não acessam o DOM ao serem importados, o que permite testar
boa parte do runtime em Node puro.

**Eventos.** `EventDispatcher` implementa captura, alvo e bolha, subindo pela cadeia de `parent`
do alvo, sem depender das classes de exibição.

**3D.** Cada `Stage3D` usa um canvas WebGL posicionado atrás do canvas 2D. `Context3D` expõe
buffers, programas e texturas; os programas são escritos em AGAL 1 e o `AGALMiniAssembler` os
converte para GLSL. A cena de alto nível (`scene3d/`, pacote `stagescript.scene3d`) é construída
sobre o `Context3D`, com materiais também em AGAL.

**DOM como classes.** `html/registry.ts` mantém um objeto por elemento e decide qual classe
representa cada tag ou seletor; `Html` é a fachada. `<html-stage>` é o elemento que hospeda um
palco dentro da página. Veja o guia de [HTML e DOM](guide/06-html-dom.md).

**Rede.** `HttpClient` usa `fetch`; `Json` cria instâncias das suas classes com as tabelas que o
compilador gerou. `WebSocketClient` e `SignalRClient` compartilham a base `RealtimeClient`
(ouvintes, fila, estados e reconexão). O SignalR fica em entrada separada, com
`@microsoft/signalr` como dependência opcional.

**React.** `stagescript/react` funciona nos dois sentidos: palco e classes dentro do React
(`StsStage`, `Sts`, `useStsObject`, `useStsEvent`) e React dentro do `.sts` (`ReactComponent` e,
experimental, `Component`). Há uma regra de posse: o que o React criou, só o React move, remove ou
troca (`react/ownership.ts`). Só no cliente, sem renderização no servidor.

## Três formas de compilar

| Forma | Caminho no código | Saída |
|---|---|---|
| No navegador | `loader.ts` → `compileProject` | módulo executado na hora |
| `stsc` | `bin/stsc.mjs` → `tooling/compileFromFs.ts` | arquivo `.js` (ES ou IIFE); opcionalmente `.d.ts` e source map |
| Vite | `vite-plugin.ts` → `tooling/compileFromFs.ts` | módulo ES dentro do bundle da aplicação |

`npm run build` gera em `dist/` o runtime, as entradas opcionais, os arquivos para `<script src>`,
as ferramentas de Node (`dist/node/`) e `stagescript-types.json`, o conjunto de declarações que o
compilador recebe (`scripts/gen-types.mjs`).

## Decisões de projeto

- **Reaproveitar o TypeScript.** Análise, verificação de tipos e emissão são dele; o projeto cuida
  só das diferenças de sintaxe e de semântica.
- **Uma instância do runtime por página.** O código gerado e as entradas `react` e `signalr`
  importam `stagescript` em vez de embutir cópias, para que classes, estáticos e registros
  sejam os mesmos.
- **Um módulo por compilação.** As classes do projeto saem juntas num só arquivo; no Vite, salvar
  um `.sts` recarrega a página.
- **Nomes de pacote próprios.** O runtime é `stagescript.*`, e os pacotes seguem as pastas de
  `src/`, com uma exceção: `stagescript.net.SignalRClient` mora em `src/signalr/`, a entrada
  separada que carrega a dependência opcional.

## Limites conhecidos

- A API cobre uma parte do que o AS3 oferecia; veja as
  [limitações](guide/09-referencia.md#limitações-conhecidas) e o que a
  [linguagem não suporta](guide/02-linguagem.md#não-suportado).
- Stage3D aceita só AGAL 1 e não oferece teste de stencil (`setStencilActions`).
- A compilação no navegador baixa o compilador do TypeScript (alguns megabytes) e é refeita a cada
  carregamento. Para publicar, compile antes com `stsc` ou Vite.
- Os testes (`npm test`) usam Vitest, em Node e happy-dom. A conferência em navegador de verdade é
  feita à parte, no Chrome: `scripts/capture-*.mjs` para as demos `hello`, `game`, `cube3d`,
  `scene3d`, `ui` e `movieclip`, e `scripts/check-pages.mjs` para a versão publicada, em tela de
  computador e de celular.
