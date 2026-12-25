/**
 * `SignalRClient` em três níveis: conexão simulada;
 * a biblioteca oficial contra um servidor que fala o protocolo JSON; e um hub ASP.NET Core real,
 * só quando há `dotnet` na máquina.
 */
// @ts-ignore -- node só nos testes
import { execFileSync, spawn } from "node:child_process";
// @ts-ignore
import { readdirSync, readFileSync, statSync } from "node:fs";
// @ts-ignore
import { createServer } from "node:http";
// @ts-ignore
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { compileProject } from "../src/compiler";
import * as runtime from "../src/index";
import { IRealtimeClient, Json, RealtimeError, RealtimeEvent } from "../src/index";
import { SignalRClient, type HubConnectionLike } from "../src/signalr";
import { typeFiles } from "./tipos";

const root: string = join(import.meta.dirname, "..");

class Recibo {
  id = 0;
  total = NaN;
}
Json.register(Recibo, { id: "int", total: "Number" });

const until = async (test: () => boolean, tries = 500) => {
  for (let i = 0; i < tries && !test(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(test()).toBe(true);
};
const failure = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("não rejeitou");
};

/* ---------- conexão simulada ---------- */

function fakeConnection() {
  const handlers = new Map<string, Function[]>();
  const callbacks: Record<string, (arg?: any) => void> = {};
  const fake = {
    state: "Disconnected",
    starts: 0,
    sent: [] as unknown[][],
    handlers,
    start: vi.fn(async () => {
      fake.starts++;
      fake.state = "Connected";
    }),
    stop: vi.fn(async () => {
      fake.state = "Disconnected";
    }),
    send: vi.fn(async (...args: unknown[]) => void fake.sent.push(args)),
    invoke: vi.fn(async (name: string, ...args: any[]): Promise<any> => (name === "Somar" ? { ...args[0], total: args[0].total + 1 } : args)),
    on(name: string, fn: Function) {
      handlers.set(name.toLowerCase(), [...(handlers.get(name.toLowerCase()) ?? []), fn]);
    },
    off(name: string, fn: Function) {
      handlers.set(name.toLowerCase(), (handlers.get(name.toLowerCase()) ?? []).filter((f) => f !== fn));
    },
    onreconnecting: (cb: any) => void (callbacks.reconnecting = cb),
    onreconnected: (cb: any) => void (callbacks.reconnected = cb),
    onclose: (cb: any) => void (callbacks.close = cb),
    receive: (name: string, ...args: unknown[]) => (handlers.get(name.toLowerCase()) ?? []).forEach((f) => f(...args)),
    drop: (event: "reconnecting" | "reconnected" | "close", arg?: unknown) => {
      fake.state = event === "reconnecting" ? "Reconnecting" : event === "reconnected" ? "Connected" : "Disconnected";
      callbacks[event]!(arg);
    },
  };
  return fake satisfies HubConnectionLike & Record<string, unknown>;
}

describe("conexão simulada", () => {
  const setup = (options: object = {}) => {
    const connection = fakeConnection();
    const client = new SignalRClient("http://x/sala", { connection, ...options });
    const log: string[] = [];
    for (const type of ["open", "close", "reconnecting", "reconnected"]) client.addEventListener(type, () => log.push(type));
    return { connection, client, log };
  };

  it("on, send, request e invoke com vários argumentos", async () => {
    const { connection, client, log } = setup();
    expect(runtime.__is(client, IRealtimeClient)).toBe(true);
    const got: unknown[] = [];
    const listener = (r: Recibo, extra?: string) => got.push(r, extra);
    client.on("Eco", Recibo, listener);
    await client.connect();
    connection.receive("eco", { id: 1, total: 2 }, "extra");
    expect(got[0]).toBeInstanceOf(Recibo);
    expect(got[1]).toBe("extra");
    client.off("Eco", listener);
    connection.receive("eco", { id: 1 });
    expect(got).toHaveLength(2);
    expect(connection.handlers.get("eco")).toEqual([]);

    client.send("Eco", Object.assign(new Recibo(), { id: 3, total: 1 }));
    client.send("Ping");
    expect(connection.sent).toEqual([["Eco", { id: 3, total: 1 }], ["Ping"]]);
    const answer = await client.request("Somar", { id: 1, total: 1 }, Recibo);
    expect([answer instanceof Recibo, answer.total]).toEqual([true, 2]);
    expect(await client.invoke("Juntar", ["a", new Date(0)])).toEqual(["a", "1970-01-01T00:00:00.000Z"]);
    connection.invoke.mockImplementationOnce(() => new Promise(() => {}));
    expect((await failure(client.invoke("Mudo", [], Recibo, { timeout: 20 }))).kind).toBe("timeout");
    await client.close();
    expect(log).toEqual(["open", "close"]);
  });

  it("a biblioteca reconecta; a camada só traduz estados, enfileira e nunca chama start()", async () => {
    const { connection, client, log } = setup();
    client.on("eco", () => {});
    await client.connect();
    connection.drop("reconnecting", new Error("caiu"));
    expect(client.state).toBe("reconnecting");
    client.send("Fila", 1);
    expect(connection.sent).toEqual([]);
    client.addEventListener("reconnected", () => client.send("Sala"));
    connection.drop("reconnected");
    expect(connection.sent).toEqual([["Sala"], ["Fila", 1]]);
    connection.drop("reconnecting");
    connection.drop("close", new Error("desisti"));
    expect([client.state, connection.starts]).toEqual(["closed", 1]);
    expect(() => client.send("x")).toThrow(RealtimeError);
    expect(log).toEqual(["open", "reconnecting", "reconnected", "reconnecting", "close"]);
  });

  it("encerramento pelo servidor vai para CLOSED sem reconectar", async () => {
    const { connection, client, log } = setup();
    await client.connect();
    connection.drop("close");
    expect([client.state, connection.starts, log]).toEqual(["closed", 1, ["open", "close"]]);
  });

  it("fila antes de conectar, ERROR na decodificação, close limpa tudo", async () => {
    const { connection, client } = setup({ queue: 1 });
    const errors: unknown[] = [];
    client.addEventListener("error", (e: RealtimeEvent) => errors.push(e.error));
    client.send("a", 1);
    expect(() => client.send("b")).toThrow(/cheia/);
    client.on("eco", Recibo, () => {});
    await client.connect();
    expect(connection.sent).toEqual([["a", 1]]);
    connection.receive("eco", { total: "x" });
    expect(errors).toHaveLength(1);
    connection.send.mockRejectedValueOnce(new Error("falhou o envio"));
    client.send("c");
    await until(() => errors.length === 2);
    vi.useFakeTimers();
    try {
      connection.invoke.mockImplementationOnce(() => new Promise(() => {}));
      const pending = failure(client.request("d"));
      await client.close();
      expect((await pending).kind).toBe("fechado");
      expect(vi.getTimerCount()).toBe(0);
      expect(connection.handlers.get("eco")).toEqual([]);
      expect(connection.stop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("falha na primeira conexão rejeita connect()", async () => {
    const { connection, client } = setup();
    connection.start.mockRejectedValueOnce(new Error("sem servidor"));
    expect((await failure(client.connect())).message).toContain("sem servidor");
    expect(client.state).toBe("closed");
  });
});

/* ---------- biblioteca oficial contra um servidor do protocolo JSON ---------- */

const END = "\x1e";

function protocolServer() {
  const server = createServer((req: any, res: any) => {
    if (req.url.startsWith("/sala/negotiate")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          negotiateVersion: 1,
          connectionId: "c",
          connectionToken: "t",
          availableTransports: [{ transport: "WebSockets", transferFormats: ["Text"] }],
        }),
      );
    }
    res.writeHead(404).end();
  });
  const sockets = new WebSocketServer({ server });
  const tokens: string[] = [];
  const messages: any[] = [];
  sockets.on("connection", (socket, request: any) => {
    const token =
      new URL(request.url, "http://x").searchParams.get("access_token") ??
      String(request.headers.authorization ?? "").replace("Bearer ", "");
    tokens.push(token);
    const send = (message: object) => socket.send(JSON.stringify(message) + END);
    let shaken = false;
    socket.on("message", (raw) => {
      for (const text of String(raw).split(END).filter(Boolean)) {
        const message = JSON.parse(text);
        if (!shaken) {
          shaken = true;
          send({});
          continue;
        }
        if (message.type !== 1) continue;
        messages.push(message);
        const [first] = message.arguments;
        const done = (result: unknown) => send({ type: 3, invocationId: message.invocationId, result });
        if (message.target === "Eco") send({ type: 1, target: "Eco", arguments: [first] });
        if (message.target === "Somar") done({ ...first, total: first.total + 1 });
        if (message.target === "Token") done(token);
        if (message.target === "Juntar") done(message.arguments.join(""));
        if (message.target === "Negar") send({ type: 3, invocationId: message.invocationId, error: "negado" });
        if (message.target === "Cair") socket.terminate();
        if (message.target === "Encerrar") send({ type: 7 });
      }
    });
  });
  return {
    tokens,
    messages,
    listen: () => new Promise<string>((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as any).port}/sala`))),
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets.clients) socket.terminate();
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

/** O mesmo roteiro serve ao servidor de protocolo e ao hub real. */
async function exercise(url: string) {
  let calls = 0;
  const client = new SignalRClient(url, {
    accessToken: async () => `segredo-${++calls}`,
    reconnect: { initial: 20, max: 50, jitter: 0, attempts: 50 },
  });
  const log: string[] = [];
  for (const type of ["open", "close", "reconnecting", "reconnected"]) client.addEventListener(type, () => log.push(type));
  const got: Recibo[] = [];
  client.on("Eco", Recibo, (r) => got.push(r));
  await client.connect();
  client.send("Eco", { id: 1, total: 2 });
  await until(() => got.length === 1);
  expect(got[0]).toBeInstanceOf(Recibo);
  const answer = await client.request("Somar", { id: 1, total: 2 }, Recibo);
  expect([answer instanceof Recibo, answer.total]).toEqual([true, 3]);
  expect(await client.invoke("Juntar", ["a", "b"])).toBe("ab");
  expect(await client.request("Token")).toMatch(/^segredo-\d+$/);
  return { client, log, got };
}

describe("biblioteca oficial contra um servidor do protocolo", () => {
  const server = protocolServer();
  let url = "";
  beforeAll(async () => void (url = await server.listen()));
  afterAll(async () => void (await server.close()));

  it("on, send, invoke, token, reconexão e encerramento", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { client, log, got } = await exercise(url);
    expect((await failure(client.request("Negar"))).message).toContain("negado");
    client.send("Cair");
    await until(() => log.includes("reconnected"));
    expect(log).toEqual(["open", "reconnecting", "reconnected"]);
    client.send("Eco", { id: 2, total: 0 });
    await until(() => got.length === 2);
    expect(new Set(server.tokens).size).toBeGreaterThan(1);
    client.send("Encerrar");
    await until(() => client.state === "closed");
    expect(log.at(-1)).toBe("close");
    await client.close();
    quiet.mockRestore();
    warn.mockRestore();
  });
});

/* ---------- hub ASP.NET Core real ---------- */

function hasDotnet(): boolean {
  try {
    execFileSync("dotnet", ["--version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}
const dotnet = hasDotnet();
if (!dotnet) console.warn("[n-signalr] PULADO: sem `dotnet` nesta máquina, o hub ASP.NET Core real NÃO FOI VERIFICADO.");

describe.skipIf(!dotnet)(`hub ASP.NET Core real${dotnet ? "" : " (PULADO: sem dotnet, não verificado)"}`, () => {
  const project = join(root, "tests/fixtures/signalr-hub");
  const port = 40000 + Math.floor(Math.random() * 10000);
  let hub: any;
  const start = () =>
    new Promise<void>((resolve, reject) => {
      hub = spawn("dotnet", [join(project, "bin/Release/net8.0/SignalRHub.dll"), "--urls", `http://127.0.0.1:${port}`], {
        env: { ...(globalThis as any).process.env, DOTNET_ROLL_FORWARD: "Major" },
      });
      hub.stdout.on("data", (data: unknown) => String(data).includes("PRONTO") && resolve());
      hub.on("exit", (code: number) => reject(new Error(`hub saiu com ${code}`)));
    });
  const stop = () =>
    new Promise<void>((resolve) => {
      hub.on("exit", () => resolve());
      hub.kill("SIGKILL");
    });

  beforeAll(async () => {
    execFileSync("dotnet", ["build", "-c", "Release", project], { stdio: "pipe" });
    await start();
  }, 180000);
  afterAll(async () => void (hub && (await stop())));

  it("hub real, matando e religando o processo na mesma porta", async () => {
    const { client, log, got } = await exercise(`http://127.0.0.1:${port}/sala`);
    await stop();
    await until(() => client.state === "reconnecting");
    await start();
    await until(() => log.includes("reconnected"), 3000);
    client.send("Eco", { id: 2, total: 0 });
    await until(() => got.length === 2);
    client.send("Derrubar");
    await until(() => client.state === "closed");
    await client.close();
  }, 120000);
});

/* ---------- compilador, pacote e arquivos ---------- */

describe(".sts e pacote", () => {
  it("stagescript.net.SignalRClient vem de stagescript/signalr, com tabela e tipos", async () => {
    const sources: Record<string, string> = {
      "Recibo.sts": `package { public class Recibo { public var id:int; public var total:Number; } }`,
      "Main.sts": `package {
  import stagescript.net.SignalRClient;
  public class Main {
    public async function test(connection:*):Array {
      var hub:SignalRClient = new SignalRClient("http://x", { connection: connection });
      await hub.connect();
      var r:Recibo = await hub.request("Somar", { id: 1, total: 1 }, Recibo);
      var v:Recibo = await hub.invoke("Somar", [r], Recibo);
      return [r is Recibo, v.total];
    }
  }
}`,
    };
    const result = compileProject({
      entry: "Main.sts",
      readFile: (p) => sources[p],
      typeFiles,
      format: "iife",
      globals: { "stagescript/signalr": "StageScriptSignalR" },
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain("StageScriptSignalR.SignalRClient");
    const Main = new Function("StageScript", "StageScriptSignalR", `return ${result.code}`)(runtime, { SignalRClient });
    expect(await new Main().test(fakeConnection())).toEqual([true, 3]);
  }, 30000);

  it("o IIFE usa o runtime e o signalR globais, sem segunda instância", () => {
    const code: string = readFileSync(join(root, "dist/stagescript.signalr.iife.js"), "utf8");
    const exports = new Function("StageScript", "signalR", `${code}; return StageScriptSignalR;`)(runtime, {
      HubConnectionBuilder: vi.fn(),
      LogLevel: {},
    });
    expect(Object.getPrototypeOf(exports.SignalRClient)).toBe(runtime.__RealtimeClient);
  });

  const files = (dir: string): string[] =>
    (readdirSync(dir) as string[]).flatMap((name) => {
      if (["bin", "obj", "node_modules", "dist"].includes(name)) return [];
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : [path];
    });

  it("nenhuma biblioteca de terceiros dentro de dist", () => {
    // trechos que só existem no código das bibliotecas
    const marks = ["negotiateVersion", "Server timeout elapsed", "Sec-WebSocket-Key"];
    const dist = join(root, "dist");
    const built = (readdirSync(dist, { recursive: true }) as string[]).filter((f) => f.endsWith(".js"));
    expect(built).toContain("stagescript.signalr.js");
    for (const file of built) {
      const code: string = readFileSync(join(dist, file), "utf8");
      expect([file, marks.filter((m) => code.includes(m))]).toEqual([file, []]);
    }
    for (const config of (readdirSync(root) as string[]).filter((f) => /^vite.*\.config\.ts$/.test(f))) {
      const text: string = readFileSync(join(root, config), "utf8");
      expect([config, text.includes('"@microsoft/signalr"'), text.includes('"ws"')]).toEqual([config, true, true]);
    }
  });

  it("as partes de dados e tempo real não citam os pacotes do AS3, caminhos de usuário nem e-mails", () => {
    const list = [
      ...files(join(root, "src/net")),
      ...files(join(root, "src/signalr")),
      ...files(join(root, "demo/net")),
      ...files(join(root, "tests/fixtures/signalr-hub")),
      join(root, "src/compiler/json.ts"),
      join(root, "docs/guide/11-json-e-http.md"),
      join(root, "docs/guide/12-tempo-real.md"),
      ...(readdirSync(join(root, "tests")) as string[]).filter((f) => /^n-(json|http|websocket|signalr).*\.test\.ts$/.test(f)).map((f) => join(root, "tests", f)),
    ];
    const forbidden = [new RegExp(`\\b(fla${"sh"}|com\\.ado${"be"})\\.\\w`), /\/(home|Users)\/\w/, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i];
    for (const file of list) {
      const text: string = readFileSync(file, "utf8");
      expect([file, forbidden.filter((r) => r.test(text))]).toEqual([file, []]);
    }
  });
});
