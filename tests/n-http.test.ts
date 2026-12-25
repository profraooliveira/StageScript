/** `HttpClient` contra um servidor `node:http`, com `.sts` compilado e executado. */
// @ts-ignore -- node só nos testes
import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileProject } from "../src/compiler";
import * as runtime from "../src/index";
import { HttpClient, HttpError, Json, JsonError, NetError, URLVariables } from "../src/index";
import { typeFiles } from "./tipos";


interface Received {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}
const requests: Received[] = [];
/** caminhos cuja conexão o cliente fechou antes da resposta */
const aborted: string[] = [];
let server: any;
let base = "";

beforeAll(async () => {
  server = createServer((req: any, res: any) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    res.on("close", () => {
      if (!res.writableFinished) aborted.push(req.url);
    });
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      const json = (value: unknown, status = 200) => {
        res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
        res.end(typeof value === "string" ? value : JSON.stringify(value));
      };
      const path = req.url.split("?")[0];
      if (path === "/usuarios/1") return json({ id: 1, nome: "Ana", endereco: { cidade: "Recife" }, pedidos: [{ total: 2.5 }] });
      if (path === "/usuarios") return json([{ id: 1 }, { id: 2 }]);
      if (path === "/eco") return json({ method: req.method, type: req.headers["content-type"] ?? null, body });
      if (path === "/texto") return res.end("olá");
      if (path === "/vazio") return res.writeHead(204).end();
      if (path === "/oco") return res.writeHead(200).end();
      if (path === "/quebrado") return json("{nao");
      if (path === "/frase") return json(JSON.stringify("oi"));
      if (path === "/erro") return json({ motivo: "nao achei" }, 404);
      if (path === "/protegido") {
        return req.headers.authorization === "Bearer novo" ? json({ id: 7 }) : json({ motivo: "expirou" }, 401);
      }
      if (path === "/lento") return; // nunca responde
      if (path === "/meio") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.write('{"id":'); // o corpo nunca termina
      }
      json({}, 500);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const last = () => requests[requests.length - 1]!;
const failure = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("não rejeitou");
};
const until = async (test: () => boolean) => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(test()).toBe(true);
};

const model = {
  "Usuario.sts": `package {
    public class Usuario {
      public var id:int;
      public var nome:String;
      public var endereco:Endereco;
      public var pedidos:Vector.<Item>;
      public function saudar():String { return "oi " + nome; }
    }
  }`,
  "Endereco.sts": `package { public class Endereco { public var cidade:String; } }`,
  "Item.sts": `package { public class Item { public var total:Number; } }`,
};
const mainClass = (body: string) => `package {
  import stagescript.net.HttpClient;
  import stagescript.net.HttpError;
  import stagescript.net.HttpRequest;
  public class Main {
    ${body}
  }
}`;
const compile = (body: string) => {
  const sources: Record<string, string> = { ...model, "Main.sts": mainClass(body) };
  return compileProject({ entry: "Main.sts", readFile: (p) => sources[p], typeFiles, format: "iife" });
};

describe("HttpClient a partir de .sts", () => {
  it("get e getList tipados; post codifica a instância", async () => {
    const result = compile(`
      public async function test(base:String):Array {
        var api:HttpClient = new HttpClient(base);
        var u:Usuario = await api.get("/usuarios/1", Usuario);
        var todos:Vector.<Usuario> = await api.getList("usuarios", Usuario);
        var cru:* = await api.get("/usuarios/1");
        var eco:* = await api.post("/eco", u);
        return [u, todos, cru, eco, u is Usuario, u.endereco is Endereco, u.pedidos[0] is Item, u.saudar()];
      }`);
    expect(result.diagnostics).toEqual([]);
    const Main = new Function("StageScript", `return ${result.code}`)(runtime);
    const [u, todos, cru, eco, isUser, isAddress, isItem, greeting] = await new Main().test(base);
    expect([isUser, isAddress, isItem, greeting]).toEqual([true, true, true, "oi Ana"]);
    expect(todos.map((x: any) => [x.saudar, x.id].map((v) => typeof v))).toEqual([["function", "number"], ["function", "number"]]);
    expect(cru.constructor).toBe(Object);
    expect(eco.type).toBe("application/json");
    expect(JSON.parse(eco.body)).toEqual(JSON.parse(Json.encode(u)));
    expect(JSON.parse(eco.body).pedidos).toEqual([{ total: 2.5 }]);
  });

  it("compila sem cast; tipo incompatível e await esquecido são erros na linha do .sts", () => {
    const cases: [string, RegExp][] = [
      [`var i:Item = await api.get("/u", Usuario);`, /not assignable|is missing/],
      [`var l:Vector.<Item> = await api.getList("/u", Usuario);`, /not assignable/],
      [`var u:Usuario = api.get("/u", Usuario);`, /is missing|missing the following|not assignable/],
    ];
    for (const [statement, message] of cases) {
      const result = compile(`public async function t():void { var api:HttpClient = new HttpClient();
        ${statement}
      }`);
      expect(result.diagnostics.map((d) => [d.file, d.line])).toEqual([["Main.sts", 7]]);
      expect(result.diagnostics[0]!.message).toMatch(message);
    }
  });

  it("interceptador renova o token no 401; HttpError é capturável por tipo", async () => {
    const result = compile(`
      private var token:String = "velho";
      public async function test(base:String):Array {
        var api:HttpClient = new HttpClient(base);
        api.addRequestInterceptor(function(req:HttpRequest):void { req.headers["Authorization"] = "Bearer " + token; });
        api.addResponseInterceptor(async function(res:*) {
          if (res.status != 401 || res.request.attempt > 1) return res;
          token = "novo";
          return await res.request.resend();
        });
        var u:Usuario = await api.get("/protegido", Usuario);
        try { await api.get("/erro", Usuario); }
        catch (e:HttpError) { return [u.id, e.status, e.body.motivo]; }
        return [];
      }`);
    expect(result.diagnostics).toEqual([]);
    const Main = new Function("StageScript", `return ${result.code}`)(runtime);
    expect(await new Main().test(base)).toEqual([7, 404, "nao achei"]);
  });
});

describe("HttpClient: comportamento", () => {
  it("os cinco verbos", async () => {
    const api = new HttpClient(base);
    for (const [name, call] of [
      ["GET", () => api.get("/eco")],
      ["POST", () => api.post("/eco", { a: 1 })],
      ["PUT", () => api.put("/eco", { a: 1 })],
      ["PATCH", () => api.patch("/eco", { a: 1 })],
      ["DELETE", () => api.delete("/eco")],
    ] as const) {
      expect((await call()).method).toBe(name);
    }
  });

  it("texto, formulário, binário e URLVariables passam como são", async () => {
    const api = new HttpClient(base);
    expect((await api.post("/eco", "cru")).body).toBe("cru");
    expect((await api.post("/eco", new TextEncoder().encode("bin"))).body).toBe("bin");
    const form = new FormData();
    form.set("campo", "valor");
    const sent = await api.post("/eco", form);
    expect(sent.type).toMatch(/^multipart\/form-data/);
    expect(sent.body).toContain("valor");
    const vars = await api.post("/eco", new URLVariables("a=1"));
    expect([vars.type, vars.body]).toEqual(["application/x-www-form-urlencoded", "a=1"]);
  });

  it("opções do cliente e da chamada se somam, a chamada vence", async () => {
    const api = new HttpClient(base + "/", { headers: { "X-A": "1", "x-b": "1" }, query: { v: 1, tag: "a" } });
    await api.get("/eco?z=0", {
      headers: { "X-B": "2" },
      query: { tag: ["b", "c"], nada: null, quando: new Date(0) },
    });
    expect(last().url).toBe("/eco?z=0&v=1&tag=b&tag=c&quando=1970-01-01T00%3A00%3A00.000Z");
    expect([last().headers["x-a"], last().headers["x-b"]]).toEqual(["1", "2"]);
  });

  it("tolerante por cliente", async () => {
    class A {
      id = "";
    }
    Json.register(A, { id: "String" });
    const warnings: unknown[] = [];
    const api = new HttpClient(base, { tolerant: true, onWarning: (w) => warnings.push(w) });
    expect((await api.get("/usuarios/1", A)).id).toBe("1");
    expect(warnings).toHaveLength(1);
  });

  it("interceptadores em ordem, assíncronos, e quem não devolve mantém o objeto", async () => {
    const order: string[] = [];
    const api = new HttpClient(base);
    api.addRequestInterceptor(async (r) => {
      await new Promise((done) => setTimeout(done, 5));
      order.push("req1");
      r.headers["X-Um"] = "sim";
    });
    api.addRequestInterceptor((r) => void order.push("req2 " + r.headers["X-Um"]));
    api.addResponseInterceptor((r) => void order.push("res1 " + r.status));
    api.addResponseInterceptor((r) => {
      order.push("res2");
      r.text = '"trocado"';
      return r;
    });
    expect(await api.get("/vazio")).toBeNull();
    order.length = 0;
    expect(await api.get("/usuarios")).toBe("trocado");
    expect(order).toEqual(["req1", "req2 sim", "res1 200", "res2"]);
  });

  it("HttpError com status, texto, URL, método e corpo", async () => {
    const error = await failure(new HttpClient(base).post("/erro", { a: 1 }));
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toBeInstanceOf(NetError);
    expect([error.kind, error.status, error.statusText, error.url, error.method]).toEqual([
      "status",
      404,
      "Not Found",
      `${base}/erro`,
      "POST",
    ]);
    expect(error.body).toEqual({ motivo: "nao achei" });
  });

  it("tempo limite e cancelamento são distintos e abortam a rede", async () => {
    const api = new HttpClient(base);
    const timeout = await failure(api.get("/lento?t=1", { timeout: 50 }));
    expect([timeout.name, timeout.kind]).toEqual(["NetError", NetError.TIMEOUT]);
    await until(() => aborted.includes("/lento?t=1"));

    const controller = new AbortController();
    const pending = failure(api.get("/lento?c=1", { signal: controller.signal }));
    await until(() => requests.some((r) => r.url === "/lento?c=1"));
    controller.abort();
    expect((await pending).kind).toBe(NetError.CANCELED);
    await until(() => aborted.includes("/lento?c=1"));

    // já cancelado: nada sai
    const count = requests.length;
    expect((await failure(api.get("/eco", { signal: controller.signal }))).kind).toBe(NetError.CANCELED);
    expect(requests.length).toBe(count);

    // o limite cobre também a leitura do corpo
    expect((await failure(api.get("/meio", { timeout: 80 }))).kind).toBe(NetError.TIMEOUT);
  });

  it("rede, decodificação e status são erros diferentes", async () => {
    class U {
      id = 0;
    }
    Json.register(U, { id: "int" });
    const network = await failure(new HttpClient("http://127.0.0.1:1").get("/x"));
    expect([network instanceof HttpError, network.kind, !!network.cause]).toEqual([false, "rede", true]);
    const api = new HttpClient(base);
    for (const path of ["/quebrado", "/oco", "/texto", "/frase"]) {
      const error = await failure(api.get(path, U));
      expect([path, error instanceof JsonError]).toEqual([path, true]);
    }
    expect(await api.get("/vazio", U)).toBeNull();
    expect(await api.get("/texto")).toBe("olá");
    expect(await api.get("/frase")).toBe("oi");
    expect((await failure(api.getList("/usuarios/1", U))).expected).toBe("Array");
  });

  it("transporte injetado, sem rede", async () => {
    const seen: [string, RequestInit][] = [];
    const api = new HttpClient("https://exemplo.invalid/api", {
      credentials: "include",
      fetch: async (url, init) => {
        seen.push([url, init]);
        return { status: 200, statusText: "OK", url, headers: new Headers(), text: async () => "ok" };
      },
    });
    expect(await api.get("a")).toBe("ok");
    expect(seen[0]![0]).toBe("https://exemplo.invalid/api/a");
    expect(seen[0]![1].credentials).toBe("include");
    // um transporte que ignora o `signal` não prende a chamada
    const deaf = new HttpClient("", { fetch: () => new Promise(() => {}) });
    expect((await failure(deaf.get("/x", { timeout: 20 }))).kind).toBe(NetError.TIMEOUT);
  });

  it("o tempo limite cobre os interceptadores que nunca resolvem", async () => {
    let calls = 0;
    const answer = async (url: string) => {
      calls++;
      return { status: 200, statusText: "OK", url, headers: new Headers(), text: async () => "ok" };
    };
    const never = () => new Promise<never>(() => {});
    const outcome = (promise: Promise<unknown>) =>
      Promise.race([
        promise.then(() => "resolveu", (error) => error.kind),
        new Promise((resolve) => setTimeout(() => resolve("pendurada"), 1000)),
      ]);

    const before = new HttpClient("", { fetch: answer, timeout: 30 });
    before.addRequestInterceptor(never);
    expect(await outcome(before.get("/x"))).toBe(NetError.TIMEOUT);
    expect(calls).toBe(0);

    const after = new HttpClient("", { fetch: answer, timeout: 30 });
    after.addResponseInterceptor(never);
    expect(await outcome(after.get("/x"))).toBe(NetError.TIMEOUT);
    expect(calls).toBe(1);
  });

  it("depois do tempo limite, um resend() do interceptador não envia nada", async () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let calls = 0;
    const answer = async (url: string) => {
      const status = ++calls === 1 ? 401 : 200;
      return { status, statusText: "", url, headers: new Headers(), text: async () => "ok" };
    };
    const resent: string[] = [];
    const resend = (response: any) =>
      response.request.resend().then(
        () => void resent.push("enviou"),
        (error: any) => void resent.push(error.kind),
      );

    // o prazo vence antes do resend()
    const api = new HttpClient("", { fetch: answer, timeout: 30 });
    api.addResponseInterceptor(async (response) => {
      await wait(80);
      await resend(response);
    });
    expect((await failure(api.post("/x", { a: 1 }))).kind).toBe(NetError.TIMEOUT);
    await wait(120);
    expect([calls, resent]).toEqual([1, [NetError.TIMEOUT]]);

    // o prazo vence com o resend() ainda nos interceptadores de requisição
    calls = 0;
    resent.length = 0;
    const slow = new HttpClient("", { fetch: answer, timeout: 100 });
    slow.addRequestInterceptor(async (request) => {
      if (request.attempt > 1) await wait(80);
    });
    slow.addResponseInterceptor(async (response) => {
      await wait(60);
      await resend(response);
    });
    expect((await failure(slow.post("/x", { a: 1 }))).kind).toBe(NetError.TIMEOUT);
    await wait(150);
    expect([calls, resent]).toEqual([1, [NetError.TIMEOUT]]);
  });

  it("com baseUrl, URL absoluta na chamada é recusada antes de enviar", async () => {
    let calls = 0;
    const api = new HttpClient("/", {
      fetch: async (url) => {
        calls++;
        return { status: 200, statusText: "", url, headers: new Headers(), text: async () => url };
      },
    });
    for (const url of ["https://outro.invalid/x", "//outro.invalid/x", "\\\\outro.invalid", " //outro", "/\t/outro"]) {
      expect((await failure(api.get(url))).name).toBe("ArgumentError");
    }
    expect(calls).toBe(0);
    expect(await api.get("/a")).toBe("/a");
  });
});
