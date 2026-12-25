/** `WebSocketClient` contra um servidor `ws`. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { compileProject } from "../src/compiler";
import * as runtime from "../src/index";
import {
  IEventDispatcher,
  IRealtimeClient,
  Json,
  JsonError,
  RealtimeError,
  RealtimeEvent,
  RealtimeState,
  WebSocketClient,
  type WebSocketOptions,
} from "../src/index";
import { typeFiles } from "./tipos";


class Pedido {
  id = 0;
  total = NaN;
}
Json.register(Pedido, { id: "int", total: "Number" });

let server: WebSocketServer;
let url = "";
let received: any[] = [];
/** responde a cada mensagem; o padrão devolve `request` e ecoa `eco` */
let respond: (message: any, socket: any) => void;
const defaultRespond = (message: any, socket: any) => {
  if (message.type === "somar") socket.send(JSON.stringify({ type: "somar", id: message.id, data: { id: 1, total: message.data.total + 1 } }));
  if (message.type === "falhar") socket.send(JSON.stringify({ id: message.id, error: { message: "negado", codigo: 7 } }));
  if (message.type === "eco") socket.send(JSON.stringify({ type: "eco", data: message.data }));
};
const connections: any[] = [];

beforeAll(async () => {
  server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => server.on("listening", resolve));
  url = `ws://127.0.0.1:${(server.address() as any).port}`;
  server.on("connection", (socket, request) => {
    connections.push({ socket, url: request.url, protocol: socket.protocol });
    socket.on("message", (raw) => {
      const message = JSON.parse(String(raw));
      received.push(message);
      respond(message, socket);
    });
  });
});
afterAll(async () => {
  for (const socket of server.clients) socket.terminate();
  await new Promise((resolve) => server.close(resolve));
});

const clients: WebSocketClient[] = [];
function client(options: WebSocketOptions = {}, address: ConstructorParameters<typeof WebSocketClient>[0] = url) {
  respond = defaultRespond;
  const ws = new WebSocketClient(address, { reconnect: { initial: 10, max: 40, jitter: 0 }, ...options });
  clients.push(ws);
  return ws;
}
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  received = [];
  connections.length = 0;
  vi.restoreAllMocks();
});

const until = async (test: () => boolean) => {
  for (let i = 0; i < 300 && !test(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(test()).toBe(true);
};
const events = (ws: WebSocketClient) => {
  const log: string[] = [];
  for (const type of ["open", "close", "reconnecting", "reconnected"]) ws.addEventListener(type, () => log.push(type));
  return log;
};
const failure = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("não rejeitou");
};
const terminate = () => connections.forEach((c) => c.socket.terminate());

describe("API comum", () => {
  it("estados e eventos; é um EventDispatcher e um IRealtimeClient", async () => {
    const ws = client();
    const log = events(ws);
    expect(runtime.__is(ws, IRealtimeClient)).toBe(true);
    expect(runtime.__is(ws, IEventDispatcher)).toBe(true);
    expect(ws.state).toBe(RealtimeState.CLOSED);
    const connecting = ws.connect();
    expect(ws.state).toBe(RealtimeState.CONNECTING);
    expect(ws.connect()).toBe(connecting);
    await connecting;
    expect(ws.state).toBe(RealtimeState.OPEN);
    await ws.close();
    expect(ws.state).toBe(RealtimeState.CLOSED);
    expect(log).toEqual(["open", "close"]);
  });

  it("a primeira conexão não é repetida: connect() rejeita", async () => {
    const ws = client({}, "ws://127.0.0.1:1");
    const log = events(ws);
    const error = await failure(ws.connect());
    expect([error instanceof RealtimeError, error.kind, ws.state]).toEqual([true, "queda", "closed"]);
    expect(log).toEqual([]);
  });

  it("a falha de conexão diz a causa do socket, não \"conexão cancelada\"", async () => {
    const socket: any = {
      readyState: 0,
      close: () => {},
    };
    const ws = client({
      socket: () => {
        setTimeout(() => socket.onerror({ message: "getaddrinfo ENOTFOUND exemplo" }));
        return socket;
      },
    });
    const error = await failure(ws.connect());
    expect([error.kind, error.message]).toEqual(["queda", "não foi possível conectar: getaddrinfo ENOTFOUND exemplo"]);
  });

  it("on tipado ou cru, off, send com Json.encode, request tipado", async () => {
    const ws = client();
    const typed: Pedido[] = [];
    const raw: any[] = [];
    const listener = (p: Pedido) => typed.push(p);
    ws.on("eco", Pedido, listener);
    ws.on("eco", (value) => raw.push(value));
    await ws.connect();
    ws.send("eco", Object.assign(new Pedido(), { id: 2, total: 5 }));
    await until(() => raw.length === 1);
    expect(typed[0]).toBeInstanceOf(Pedido);
    expect(raw[0]).toEqual({ id: 2, total: 5 });
    expect(raw[0].constructor).toBe(Object);
    ws.off("eco", listener);
    ws.send("eco", { id: 3 });
    await until(() => raw.length === 2);
    expect(typed).toHaveLength(1);

    const answer = await ws.request("somar", { total: 2 }, Pedido);
    expect(answer).toBeInstanceOf(Pedido);
    expect(answer.total).toBe(3);
    expect(await ws.request("somar", { total: 1 })).toEqual({ id: 1, total: 2 });
    const remote = await failure(ws.request("falhar"));
    expect([remote.kind, remote.message, remote.data.codigo]).toEqual(["servidor", "negado", 7]);
    const timeout = await failure(ws.request("mudo", null, Pedido, { timeout: 30 }));
    expect(timeout.kind).toBe("timeout");
  });

  it("reconecta com espera crescente, mantém ouvintes e chama a url de novo", async () => {
    let attempts = 0;
    const ws = client({ reconnect: { initial: 10, max: 30, factor: 2, jitter: 0, attempts: 6 } }, async () => `${url}/?t=${++attempts}`);
    const log = events(ws);
    const got: unknown[] = [];
    ws.on("eco", (v) => got.push(v));
    await ws.connect();
    terminate();
    await until(() => ws.state === "open" && log.includes("reconnected"));
    expect(connections.map((c) => c.url)).toEqual(["/?t=1", "/?t=2"]);
    expect(log).toEqual(["open", "reconnecting", "reconnected"]);
    ws.send("eco", 1);
    await until(() => got.length === 1);
    // fechamento normal iniciado pelo servidor também é queda
    connections.at(-1).socket.close(1000);
    await until(() => connections.length === 3 && ws.state === "open");
  });

  it("esgotadas as tentativas, avisa a fila perdida e send passa a lançar", async () => {
    let down = false;
    const ws = client({ reconnect: { initial: 5, max: 12, jitter: 0, attempts: 3 } }, () => (down ? "ws://127.0.0.1:1" : url));
    const delays: number[] = [];
    const errors: any[] = [];
    const log = events(ws);
    ws.addEventListener("reconnecting", (e: RealtimeEvent) => delays.push(e.delay));
    ws.addEventListener("error", (e: RealtimeEvent) => errors.push(e.error));
    await ws.connect();
    down = true;
    terminate();
    await until(() => ws.state === "reconnecting");
    ws.send("eco", 1);
    const pending = failure(ws.request("somar", { total: 1 }));
    await until(() => ws.state === "closed");
    expect(delays).toEqual([5, 10, 12]);
    expect(log.at(-1)).toBe("close");
    expect((await pending).kind).toBe("queda");
    expect(errors.map((e) => e.message)).toEqual(["2 mensagem(ns) da fila não foram enviadas"]);
    expect(() => ws.send("eco", 2)).toThrow(RealtimeError);
    down = false;
    await ws.connect();
    ws.send("eco", 3);
    await until(() => received.length === 1);
    expect(received[0].data).toBe(3);
  });

  it("fila antes e durante a queda, limite, ordem depois do evento e opção de desligar", async () => {
    const ws = client({ queue: 2 });
    ws.send("a", 1);
    ws.send("b", 2);
    expect(() => ws.send("c", 3)).toThrow(/fila de envio cheia/);
    ws.addEventListener("open", () => ws.send("auth", 0));
    await ws.connect();
    await until(() => received.length === 3);
    expect(received.map((m) => m.type)).toEqual(["auth", "a", "b"]);

    received = [];
    ws.addEventListener("reconnected", () => ws.send("sala", 0));
    terminate();
    await until(() => ws.state === "reconnecting");
    ws.send("d", 4);
    await until(() => received.length === 2);
    expect(received.map((m) => m.type)).toEqual(["sala", "d"]);

    const strict = client({ queue: false });
    expect(() => strict.send("a")).toThrow(/não está aberta/);
    expect((await failure(strict.request("a"))).kind).toBe("fechado");
  });

  it("a mensagem na fila é a do momento da chamada; queda rejeita o pedido enviado sem reenviar", async () => {
    const ws = client();
    const value = { n: 1 };
    ws.send("v", value);
    value.n = 2;
    await ws.connect();
    await until(() => received.length === 1);
    expect(received[0].data).toEqual({ n: 1 });
    const pending = failure(ws.request("mudo", 1));
    await until(() => received.length === 2);
    terminate();
    expect((await pending).kind).toBe("queda");
    await until(() => ws.state === "open");
    expect(received).toHaveLength(2);
  });

  it("falha de decodificação ou no ouvinte vira ERROR e não derruba nada", async () => {
    const ws = client();
    const errors: any[] = [];
    const raw: unknown[] = [];
    const typed: Pedido[] = [];
    ws.addEventListener("error", (e: RealtimeEvent) => errors.push(e.error));
    ws.on("eco", Pedido, (p) => typed.push(p));
    ws.on("eco", () => {
      throw new Error("ouvinte");
    });
    ws.on("eco", async () => Promise.reject(new Error("assíncrono")));
    ws.on("eco", (v) => raw.push(v));
    await ws.connect();
    ws.send("eco", { total: "muito" });
    await until(() => raw.length === 1 && errors.length === 3);
    expect(errors[0]).toBeInstanceOf(JsonError);
    expect(errors[0].path).toBe("total");
    connections[0].socket.send("isto não é json");
    await until(() => errors.length === 4);
    expect([ws.state, typed.length]).toEqual(["open", 0]);

    // sem ninguém ouvindo ERROR, vai para o console
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const quiet = client();
    await quiet.connect();
    connections.at(-1).socket.send("{");
    await until(() => spy.mock.calls.length === 1);
  });
});

describe("WebSocket", () => {
  it("nomes das chaves do envelope, subprotocolo e codificador próprio", async () => {
    const ws = client({ envelope: { type: "evento", data: "corpo", id: "seq" }, protocols: "v1" });
    await ws.connect();
    respond = (m, socket) => socket.send(JSON.stringify({ seq: m.seq, corpo: "ok" }));
    expect(await ws.request("oi", 1)).toBe("ok");
    expect(received[0]).toMatchObject({ evento: "oi", corpo: 1 });
    expect(connections[0].protocol).toBe("v1");

    const custom = client({
      codec: {
        encode: (m) => JSON.stringify([m.type, m.data]),
        decode: (raw) => {
          const [type, data] = JSON.parse(raw);
          return { type, data };
        },
      },
    });
    const got: unknown[] = [];
    custom.on("x", (v) => got.push(v));
    await custom.connect();
    respond = (m, socket) => socket.send(JSON.stringify(["x", m[1]]));
    custom.send("x", 5);
    await until(() => got.length === 1);
    expect(got).toEqual([5]);
  });

  it("heartbeat; servidor mudo conta como queda", async () => {
    const ws = client({ heartbeat: { interval: 30, timeout: 40 } });
    respond = (m, socket) => m.type === "ping" && socket.send('{"type":"pong"}');
    const log = events(ws);
    await ws.connect();
    await new Promise((r) => setTimeout(r, 120));
    expect(log).toEqual(["open"]);
    expect(received.filter((m) => m.type === "ping").length).toBeGreaterThan(1);
    respond = () => {};
    await until(() => log.includes("reconnected"));
    expect(connections.length).toBeGreaterThan(1);
  });

  it("connect() que falha descarta a fila: nada antigo sai numa conexão posterior", async () => {
    let attempts = 0;
    const ws = client({}, () => (++attempts === 1 ? "ws://127.0.0.1:1" : url));
    const errors: any[] = [];
    ws.addEventListener("error", (event: any) => errors.push(event.error));
    const connecting = failure(ws.connect());
    ws.send("antiga", 1);
    const pending = failure(ws.request("somar", { total: 1 }, undefined as any, { timeout: 60000 }));
    await connecting;
    expect((ws as any)._queue).toHaveLength(0);
    expect((await pending).kind).toBe("queda");
    expect(errors.map((e) => e?.message)).toEqual(["2 mensagem(ns) da fila não foram enviadas"]);
    await ws.connect();
    ws.send("nova", 2);
    await until(() => received.some((m) => m.type === "nova"));
    // um `ping` atrasado de outro teste não conta
    expect(received.map((m) => m.type).filter((type) => type !== "ping")).toEqual(["nova"]);
  });

  it("connect() chamado no ouvinte de ERROR não herda o erro da tentativa anterior", async () => {
    let attempts = 0;
    const ws = client({}, () => (++attempts === 1 ? "ws://127.0.0.1:1" : url));
    let retry: Promise<string> | undefined;
    ws.addEventListener("error", () => {
      retry ??= ws.connect().then(
        () => "abriu",
        (error) => `rejeitou: ${error.message}`,
      );
    });
    const first = failure(ws.connect());
    ws.send("antiga", 1);
    expect((await first).kind).toBe("queda");
    expect(await retry).toBe("abriu");
    expect(ws.state).toBe(RealtimeState.OPEN);
  });

  it("close() não deixa temporizadores, ouvintes nem fila", async () => {
    // o servidor `ws` ainda encerra os sockets dos testes anteriores, com temporizadores dele
    await new Promise((r) => setTimeout(r, 100));
    vi.useFakeTimers();
    try {
      const sockets: any[] = [];
      const ws = new WebSocketClient("ws://falso", {
        heartbeat: { interval: 100 },
        socket: () => {
          const socket = { readyState: 0, binaryType: "", onopen: null, onclose: null, onerror: null, onmessage: null, send() {}, close: vi.fn() };
          sockets.push(socket);
          return socket as any;
        },
      });
      const open = () => {
        const socket = sockets.at(-1);
        socket.readyState = 1;
        socket.onopen();
      };
      const got: unknown[] = [];
      ws.on("a", (v) => got.push(v));
      const external = vi.fn();
      ws.addEventListener("open", external);
      const connecting = ws.connect();
      await vi.advanceTimersByTimeAsync(0);
      open();
      await connecting;
      const pending = failure(ws.request("x"));
      await vi.advanceTimersByTimeAsync(100);
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      await ws.close();
      expect((await pending).kind).toBe("fechado");
      expect(vi.getTimerCount()).toBe(0);
      const [socket] = sockets;
      expect([socket.onopen, socket.onmessage, socket.onclose]).toEqual([null, null, null]);
      expect(socket.close).toHaveBeenCalled();
      expect(ws.hasEventListener("open")).toBe(true);
      expect((ws as any)._handlers.size).toBe(0);

      // durante a reconexão e durante a abertura
      const second = ws.connect();
      await vi.advanceTimersByTimeAsync(0);
      open();
      await second;
      sockets.at(-1).onclose({ code: 1006 });
      ws.send("fila");
      expect(vi.getTimerCount()).toBe(1);
      await ws.close();
      expect(vi.getTimerCount()).toBe(0);
      expect((ws as any)._queue).toHaveLength(0);
      const third = failure(ws.connect());
      await vi.advanceTimersByTimeAsync(0);
      await ws.close();
      expect((await third).kind).toBe("fechado");
      expect(sockets.at(-1).onopen).toBeNull();
      await vi.advanceTimersByTimeAsync(60000);
      expect(sockets).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("close() dentro do ouvinte de RECONNECTING encerra de vez", async () => {
    const ws = client();
    ws.addEventListener("reconnecting", () => void ws.close());
    await ws.connect();
    terminate();
    await until(() => ws.state === "closed");
    await new Promise((r) => setTimeout(r, 60));
    expect(connections).toHaveLength(1);
  });
});

describe(".sts", () => {
  const compile = (body: string) => {
    const sources: Record<string, string> = {
      "Recibo.sts": `package { public class Recibo { public var id:int; public var total:Number; public function ok():Boolean { return total > 0; } } }`,
      "Item.sts": `package { public class Item { public var nome:String; } }`,
      "Main.sts": `package {
  import stagescript.net.WebSocketClient;
  import stagescript.net.IRealtimeClient;
  public class Main {
    public var ultimo:Recibo;
    ${body}
  }
}`,
    };
    return compileProject({ entry: "Main.sts", readFile: (p) => sources[p], typeFiles, format: "iife" });
  };

  it("compilado e executado contra o servidor", async () => {
    respond = defaultRespond;
    const result = compile(`
      private function chegou(r:Recibo):void { ultimo = r; }
      public async function test(url:String):Array {
        var ws:WebSocketClient = new WebSocketClient(url);
        var comum:IRealtimeClient = ws;
        comum.on("eco", Recibo, chegou);
        await comum.connect();
        var r:Recibo = await comum.request("somar", { total: 4 }, Recibo);
        ws.send("eco", r);
        await new Promise(function(resolve:Function):void { setTimeout(resolve, 100); });
        await ws.close();
        return [r.ok(), r is Recibo, ultimo.total, ultimo is Recibo, ws is IRealtimeClient];
      }`);
    expect(result.diagnostics).toEqual([]);
    const Main = new Function("StageScript", `return ${result.code}`)(runtime);
    expect(await new Main().test(url)).toEqual([true, true, 5, true, true]);
  });

  it("ouvinte de outro tipo e resposta atribuída a tipo incompatível são erros", () => {
    for (const statement of [
      `ws.on("x", Recibo, function(i:Item):void {});`,
      `var i:Item = await ws.request("x", null, Recibo);`,
    ]) {
      const result = compile(`public async function t():void { var ws:WebSocketClient = new WebSocketClient("ws://x");
        ${statement}
      }`);
      expect(result.diagnostics.map((d) => [d.file, d.line])).toEqual([["Main.sts", 7]]);
    }
  });
});
