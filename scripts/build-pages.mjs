/**
 * Monta em `pages/` a versão estática das demos, pronta para publicar na branch `gh-pages`.
 * Todos os caminhos são relativos: a pasta funciona em qualquer subpasta de um servidor estático.
 * `npm run build && npm run pages [-- --out pasta]`
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const REPO = "https://github.com/profraooliveira/StageScript";
const DIST = ["stagescript.browser.js", "stagescript.compiler.js", "stagescript-types.json", "THIRD-PARTY-NOTICES.txt"];
/** Demos servidas como estão no repositório: `.sts` compilado no navegador. */
const COPIED = ["hello", "game", "cube3d", "scene3d", "ui"];
const DEMOS = [
  { title: "Coleta Lunar", href: "demo/game/", source: "demo/game", image: "jogo.png",
    text: "Jogo em várias classes, com placar em HTML." },
  { title: "Cena 3D", href: "demo/scene3d/", source: "demo/scene3d", image: "cena3d.png",
    text: "Materiais e câmera em órbita com stagescript.scene3d. Arraste para girar." },
  { title: "Palco e painel HTML", href: "demo/hello/", source: "demo/hello", image: "palco-painel.png",
    text: "Sprites no palco 2D conversando com botões da página." },
  { title: "Cubo 3D", href: "demo/cube3d/", source: "demo/cube3d",
    text: "Stage3D com programas em AGAL." },
  { title: "Roteiro: palco", href: "demo/hello/roteiro.html", source: "demo/hello/Roteiro.sts",
    text: "O programa do palco escrito sem package e sem classe." },
  { title: "Roteiro: cubo", href: "demo/cube3d/roteiro.html", source: "demo/cube3d/Roteiro.sts",
    text: "O cubo 3D em forma de roteiro." },
  { title: "Biblioteca de UI", href: "demo/ui/", source: "demo/ui",
    text: "Web components do Shoelace usados a partir de .sts. Carrega a biblioteca de um CDN." },
  { title: "React", href: "demo/react/", source: "demo/react",
    text: "Palco dentro do React e componentes React dentro do .sts. Compilado com Vite." },
];

function card(demo) {
  const image = demo.image && existsSync(join(root, "docs/img", demo.image));
  return `      <li${image ? ' class="destaque"' : ""}>
        ${image ? `<a href="${demo.href}" tabindex="-1" aria-hidden="true"><img src="img/${demo.image}" alt=""></a>` : ""}
        <h2><a href="${demo.href}">${demo.title}</a></h2>
        <p>${demo.text}</p>
        <a class="fonte" href="${REPO}/tree/main/${demo.source}">código-fonte</a>
      </li>`;
}

/** Na versão publicada, cada demo ganha o caminho de volta para a página inicial. */
function addBackLink(file) {
  const html = readFileSync(file, "utf8");
  writeFileSync(file, html.replace(/<body[^>]*>/, (body) => `${body}\n    <a class="voltar" href="../../">← Todas as demos</a>`));
}

const index = () => `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Demos do StageScript: sintaxe no estilo ActionScript 3 em páginas HTML.">
  <link rel="icon" href="data:,">
  <title>StageScript: demos ao vivo</title>
  <style>
    :root { color-scheme: dark; --fundo: #11131a; --cartao: #1a1d27; --borda: #2c3040; --texto: #e9ebf2; --suave: #a6abbd; --realce: #7ee0c1; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--fundo); color: var(--texto); font: 16px/1.55 system-ui, sans-serif; }
    main, footer { max-width: 60rem; margin: 0 auto; padding: 0 1.25rem; }
    header { padding: 3.5rem 0 2rem; }
    h1 { margin: 0 0 .5rem; font-size: clamp(2rem, 7vw, 3rem); letter-spacing: -.02em; }
    header p { margin: 0 0 1.25rem; max-width: 38rem; color: var(--suave); }
    a { color: var(--realce); }
    nav { display: flex; flex-wrap: wrap; gap: 1.25rem; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 1rem; grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr)); }
    li { display: flex; flex-direction: column; background: var(--cartao); border: 1px solid var(--borda); border-radius: 10px; padding: 1.1rem; }
    li img { display: block; width: 100%; height: auto; border-radius: 6px; margin-bottom: .9rem; }
    h2 { margin: 0 0 .35rem; font-size: 1.1rem; }
    h2 a { color: var(--texto); }
    li p { margin: 0 0 .75rem; color: var(--suave); }
    .fonte { margin-top: auto; font-size: .875rem; }
    footer { padding-top: 2rem; padding-bottom: 3rem; color: var(--suave); font-size: .875rem; }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>StageScript</h1>
      <p>Sintaxe no estilo ActionScript 3 em páginas HTML: arquivos .sts compilados para JavaScript, com palco 2D, 3D e o DOM como classes.</p>
      <nav aria-label="Projeto">
        <a href="${REPO}">Repositório</a>
        <a href="${REPO}#readme">Documentação</a>
        <a href="${REPO}/blob/main/docs/guide/01-inicio-rapido.md">Início rápido</a>
      </nav>
    </header>
    <ul>
${DEMOS.map(card).join("\n")}
    </ul>
  </main>
  <footer>
    <p>As demos em .sts são compiladas no seu navegador; a primeira carga baixa o compilador (alguns megabytes). No celular funcionam por toque; no computador, o jogo também aceita o teclado.</p>
    <p>Projeto independente, sem vínculo com a Adobe. <a href="LICENSE.txt">Licença MIT</a> · avisos de terceiros: <a href="dist/THIRD-PARTY-NOTICES.txt">runtime e compilador</a>, <a href="demo/react/THIRD-PARTY-NOTICES.md">demo de React</a></p>
  </footer>
</body>
</html>
`;

export async function buildPages(out = join(root, "pages")) {
  for (const file of DIST) {
    if (!existsSync(join(root, "dist", file))) throw new Error(`Falta dist/${file}: rode "npm run build" antes.`);
  }
  // só apaga o que este script gerou: a marca é o `.nojekyll`
  if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, ".nojekyll"))) {
    throw new Error(`A pasta ${out} não está vazia e não foi gerada por este script.`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "dist"), { recursive: true });
  writeFileSync(join(out, ".nojekyll"), "");
  for (const file of DIST) cpSync(join(root, "dist", file), join(out, "dist", file));
  cpSync(join(root, "LICENSE"), join(out, "LICENSE.txt"));
  if (existsSync(join(root, "docs/img"))) cpSync(join(root, "docs/img"), join(out, "img"), { recursive: true });
  for (const name of COPIED) cpSync(join(root, "demo", name), join(out, "demo", name), { recursive: true });
  const react = join(root, "demo/react");
  await build({
    root: react,
    configFile: join(react, "vite.config.ts"),
    base: "./",
    logLevel: "warn",
    build: { outDir: join(out, "demo/react"), emptyOutDir: true, license: { fileName: "THIRD-PARTY-NOTICES.md" } },
  });
  cpSync(join(root, "demo/demo.css"), join(out, "demo/demo.css"));
  for (const { href } of DEMOS) addBackLink(join(out, href.endsWith("/") ? `${href}index.html` : href));
  writeFileSync(join(out, "index.html"), index());
  return { out, demos: DEMOS.map((d) => d.href) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--out");
  const { out, demos } = await buildPages(at >= 0 ? resolve(process.argv[at + 1]) : undefined);
  console.log(`pages: ${demos.length} demos em ${out}`);
}
