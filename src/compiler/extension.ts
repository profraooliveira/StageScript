/**
 * Extensão dos fontes da linguagem: o único lugar em que o compilador, o loader e as ferramentas a
 * escrevem. Sem dependências: entra também no pacote do navegador.
 */
export const SOURCE_EXT = ".sts";

export const isSource = (path: string): boolean => path.endsWith(SOURCE_EXT);

/** `game/Main` + extensão → `game/Main`; outros caminhos ficam como estão. */
export const stripExtension = (path: string): string => (isSource(path) ? path.slice(0, -SOURCE_EXT.length) : path);

/** Erro para um caminho de fonte que não termina na extensão da linguagem. */
export const extensionMessage = (path: string): string =>
  `${path}: extensão não reconhecida; os fontes StageScript terminam em ${SOURCE_EXT}.`;
