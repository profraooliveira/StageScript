/** O bundle do compilador embute o TypeScript (Apache-2.0): não pode sair sem a licença e os avisos. */
// @ts-ignore -- node só nos testes
import { readFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root: string = join(import.meta.dirname, "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");

const license = read("node_modules/typescript/LICENSE.txt");
const thirdParty = read("node_modules/typescript/ThirdPartyNoticeText.txt");

describe("avisos de licença do TypeScript embutido", () => {
  it("stagescript.compiler.js abre com a licença e os avisos", () => {
    const bundle = read("dist/stagescript.compiler.js");
    expect(bundle.startsWith("/*!")).toBe(true);
    const banner = bundle.slice(0, bundle.indexOf("\n*/") + 3);
    expect(banner).toContain("Copyright (c) Microsoft Corporation");
    expect(banner).toContain(license.replaceAll("*/", "* /"));
    expect(banner).toContain(thirdParty.replaceAll("*/", "* /"));
  });

  it("dist/THIRD-PARTY-NOTICES.txt traz os dois textos na íntegra", () => {
    const notices = read("dist/THIRD-PARTY-NOTICES.txt");
    expect(notices).toContain(license);
    expect(notices).toContain(thirdParty);
  });
});
