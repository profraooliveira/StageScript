/** Regressão: função que NÃO é `async` e devolve `Promise<int>` não converte a promessa em inteiro. */
import { describe, expect, it } from "vitest";
import { main, run } from "./f-support";

describe("retorno Promise<int> sem async", () => {
  it("método e função anônima devolvem a própria promessa", async () => {
    const { main: m } = run({
      "Main.sts": main(`
        public function inteiro():Promise<int> { return Promise.resolve(3); }
        public function semSinal():Promise<uint> {
          var f:Function = function():Promise<uint> { return Promise.resolve(4); };
          return f();
        }`),
    });
    expect(await m.inteiro()).toBe(3);
    expect(await m.semSinal()).toBe(4);
  });

  it("em função async o valor continua convertido", async () => {
    const { main: m } = run({
      "Main.sts": main(`public async function f():Promise<int> { return 1.5; }`),
    });
    expect(await m.f()).toBe(1);
  });
});
