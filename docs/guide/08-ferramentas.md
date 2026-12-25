# Ferramentas

## `stsc` (linha de comando)

```bash
node bin/stsc.mjs src/Main.sts -o build/main.js
```

| Opção | Efeito |
|---|---|
| `-o`, `--output arquivo` | grava em arquivo (sem ela, sai no stdout) |
| `--format esm` (padrão) ou `iife` | módulo ES, ou script com `var Main = ...` |
| `--no-typecheck` | não reporta erros de tipo (mais rápido) |
| `--declarations` | gera também o `.d.ts` (exige `-o`) |
| `--sts-types` | grava `Classe.d.sts.ts` ao lado do fonte ([tipos no TSX](10-react.md#tipos-no-tsx)) |
| `--sourcemap` | grava `saida.js.map` e o comentário que o liga (exige `-o`) |
| `-w`, `--watch` | recompila ao salvar |
| `-h`, `--help` | ajuda |

Sai com código diferente de 0 se houver erro, e não grava. Precisa de `npm run build` antes.

## `sts.config.json`

```json
{
  "packages": { "three": "three" },
  "globals": { "three": "THREE" },
  "frameRate": 60,
  "sources": ["jogo/Inimigo.sts"]
}
```

| Chave | `stsc` / Vite | Loader |
|---|---|---|
| `packages` | sim | sim |
| `globals` | sim | não |
| `frameRate` | não | sim |
| `sources` (arquivos a pré-carregar) | não | sim |

`stsc` e Vite procuram o arquivo na raiz das fontes e acima, até a pasta do `package.json`. O loader **só** lê se a tag tiver `sts-config="sts.config.json"`.

## Plugin Vite

`stagescript/vite` aceita `root`, `typeCheck`, `packages`, `globals` e `typeFiles`. Salvar um `.sts` recarrega a página. Veja [o exemplo](07-bibliotecas-e-frameworks.md).

## Atributos do loader

Em `<html-stage>` e em `<script type="text/stagescript">`:

| Atributo | Efeito |
|---|---|
| `src` | arquivo `.sts` ou `.js` pré-compilado (obrigatório no `<html-stage>`) |
| `data-target` | só no `<script>`: `page` (padrão) ou seletor |
| `width`, `height`, `frame-rate`, `background-color` | configuração do palco |
| `sts-typecheck="false"` * | não reporta erros de tipo (os tipos ainda são baixados) |
| `sts-errors="false"` * | sem painel de erros |
| `sts-config` | caminho do `sts.config.json` |
| `sts-packages='{"three":"three"}'` | mapa de pacotes |
| `sts-sources="jogo/Inimigo.sts"` | força a pré-carga (classes usadas só por `getDefinitionByName`) |
| `sts-root="src/"` | raiz das fontes (padrão: deduzida do `package`) |

\* também na tag do runtime. Só nela: `sts-compiler="url"`, `sts-types="url"`, `sts-manual` (não inicia sozinho).

Quando um programa sobe, o elemento emite `sts-ready` (`detail.stage`, `detail.root`) e ganha `stsStage` e `stsRoot`.

## Rastro de pilha no `.sts`

O plugin do Vite e o loader geram source map sozinhos; no `stsc`, use `--sourcemap`. O console do navegador (e o Node com `--enable-source-maps`) mostra arquivo, linha e coluna do `.sts`. O texto de `error.stack` lido pelo código continua com as posições do JavaScript gerado.

## Painel de erros

Erros aparecem no console e num painel vermelho (no palco ou no topo da página), como `arquivo:linha:coluna - mensagem`. Clique para fechar.

## Tamanho dos arquivos

| Arquivo | Tamanho | gzip | Quando baixa |
|---|---|---|---|
| `stagescript.browser.js` | 0,3 MB | ~90 KB | sempre |
| `stagescript.compiler.js` | 3,5 MB | ~1 MB | só com `.sts` |
| `stagescript-types.json` | 3 MB | ~440 KB | só com `.sts` |

## Publicar pré-compilado

```bash
node bin/stsc.mjs Main.sts -o main.js
```

```html
<html-stage src="main.js" width="640" height="360"></html-stage>
<script src="dist/stagescript.browser.js"></script>
```

A página não baixa o compilador nem os tipos, e abre bem mais rápido. Módulos externos continuam vindo do importmap.

## CSP (Content-Security-Policy)

O loader executa o código como módulo a partir de uma URL `blob:`, inclusive com `.js` pré-compilado. A política precisa de `script-src 'self' blob:` (e do hash ou nonce do importmap, se houver um). Para evitar `blob:`, empacote com o [plugin Vite](07-bibliotecas-e-frameworks.md).

Próximo: [referência](09-referencia.md).
