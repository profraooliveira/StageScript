# Avisos de terceiros

## TypeScript

Copyright (c) Microsoft Corporation. Distribuído sob a [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). Código-fonte: <https://github.com/microsoft/TypeScript>.

O que o build do StageScript redistribui:

- `dist/stagescript.compiler.js`: o compilador do TypeScript, empacotado e minificado junto com o compilador do StageScript;
- `dist/stagescript-types.json`: as declarações `lib.*.d.ts` do TypeScript, reunidas num só arquivo.

O texto completo da licença e os avisos de terceiros do próprio TypeScript são gerados pelo `npm run build` em `dist/THIRD-PARTY-NOTICES.txt`, e também abrem o `stagescript.compiler.js`. Ao copiar os arquivos de `dist/` para o seu site, leve o `THIRD-PARTY-NOTICES.txt` junto.

A licença [MIT](LICENSE) vale para o código do StageScript; o material acima continua sob a licença dele.
