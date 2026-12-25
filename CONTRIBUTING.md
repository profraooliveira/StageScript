# Como contribuir

O StageScript é mantido por uma pessoa e está na versão 0.1.0; a API pode mudar, e as respostas
podem demorar.

**Problemas e ideias:** abra uma [issue](https://github.com/profraooliveira/StageScript/issues).
Para um erro, diga o que você esperava, o que aconteceu, o navegador ou a versão do Node e mande o
menor `.sts` que reproduz o caso.

**Mudanças no código:** para algo maior que uma correção pequena, abra a issue antes. Com o
Node 22.12 ou mais novo:

```bash
npm install
npm run build
npm run check   # tipos, suíte de testes e cobertura com o limiar mínimo
```

Os scripts do `package.json`:

| Comando | O que faz |
|---|---|
| `npm run build` | constrói `dist/`: o runtime, o pacote do navegador, o compilador e os tipos |
| `npm run build:browser` | só o que a página carrega: `stagescript.browser.js` e `stagescript.compiler.js` (parte do `build`) |
| `npm run build:types` | só os tipos de `dist/` (parte do `build`) |
| `npm run server` | servidor estático da raiz do projeto, para as demos e os seus `.sts` (depois do `build`) |
| `npm run dev` | Vite na raiz, para trabalhar no runtime: `demo/smoke/` e `demo/movieclip/` importam `src/`. As demos em `.sts` também abrem (depois do `build`), menos `react` (`npx vite demo/react`); a `net` precisa do servidor `node demo/net/server.mjs` |
| `npm run typecheck` | verificação de tipos, sem gerar arquivos |
| `npm test` | a suíte de testes |
| `npm run coverage` | a suíte com a medição de cobertura |
| `npm run check` | `typecheck` e `coverage` |
| `npm run pages` | monta em `pages/` a versão estática das demos (depois do `build`) |

Rode o `npm run check` antes de propor uma mudança. A organização do código está em
[docs/architecture.md](docs/architecture.md). O runtime usa apenas pacotes `stagescript.*` e código
próprio: não envie código copiado do Flash Player ou de bibliotecas proprietárias. O que for
enviado entra sob a licença [MIT](LICENSE).

## Testes e TDD

A regra do projeto: toda mudança de comportamento entra como **dois commits**,
primeiro o teste que falha (mensagem começando com `Teste:`), depois o código que o faz passar.
Correção de defeito começa sempre pelo teste que o reproduz (e a mensagem da correção começa com
`Corrige:`). Os testes observam comportamento, não detalhes de implementação, e têm nomes em
português que dizem o que se espera.

A suíte fica em `tests/` e usa o vitest. O nome de cada arquivo tem um prefixo e um tema; para
achar onde um teste mora, procure pelo assunto:

| Assunto | Arquivos (`tests/*.test.ts`) |
|---|---|
| Compilador e linguagem | `f-compiler`, `f-interop`, `j-fidelity`, `n-json-compiler`, `n-regressions`, `n-retorno-promise`, `s-imports`, `s-roteiro*`, `u-linguagem`, `u-diagnosticos` |
| Ferramentas, loader e pacote | `h-tooling`, `g-node`, `d-barrel`, `i-loader`, `i-licenses`, `k-docs` (exemplos da documentação), `p-dev`, `p-pages`, `p-serve`, `u-entradas`, `u-ferramentas` |
| Palco 2D, lista de exibição e eventos | `a-events`, `a-utils`, `b-*`, `c-bitmapdata`, `c-movieclip`, `c-textfield`, `m-sources`, `u-texto-e-exibicao`, `u-desenho-e-midia`, `u-fontes-de-quadros`, `u-eventos-e-tempo` |
| Geometria e 3D | `a-geom`, `e-*`, `s-geometry`, `s-gltf`, `s-graph`, `s-render`, `t-scene3d-model`, `u-geometria-bordas`, `u-gpu-e-matrizes`, `u-scene3d-bordas` |
| DOM como classes e React | `g-html`, `g-component`, `h-html`, `m-html`, `r-*`, `u-html-controles` |
| Rede, armazenamento e som | `c-media-net`, `n-http`, `n-json`, `n-signalr`, `n-websocket`, `u-carga-e-rede`, `u-som` |
| Compilador e runtime juntos | `h-integration`, `u-demos` (comportamento das demos) |

Um `.sts` se testa compilando e executando: `tests/f-support.ts` faz isso com um runtime falso,
e `h-integration` e `j-fidelity` usam o runtime e os tipos reais.

```bash
npx vitest run tests/u-som.test.ts          # um arquivo só
npx vitest run -t "volume do canal"         # pelo nome do teste
npm test                                    # a suíte inteira
```

Antes do primeiro teste, a suíte roda `npm run build` se `dist/` estiver desatualizado, porque
alguns testes usam os arquivos empacotados. O limiar de cobertura está em `vite.config.ts`.
