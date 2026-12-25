# Tempo real

`WebSocketClient` (WebSocket puro) e `SignalRClient` (hub do ASP.NET Core) têm a mesma API, a interface `IRealtimeClient`. As mensagens têm **nome** e **carga**, e a carga chega como instância da sua classe (veja [JSON tipado](11-json-e-http.md)).

## Uma sala de pedidos

```actionscript
package sala {
  public class Aviso {
    public var autor:String;
    public var texto:String;
  }
}
```

```actionscript
package sala {
  public class Recibo {
    public var protocolo:int;
  }
}
```

```actionscript
package sala {
  import stagescript.net.IRealtimeClient;
  import stagescript.net.RealtimeEvent;
  import stagescript.net.WebSocketClient;

  public class Sala {
    private var ws:IRealtimeClient = new WebSocketClient("wss://exemplo.com/tempo-real");

    public async function entrar():void {
      ws.on("aviso", Aviso, aoAviso);
      ws.addEventListener(RealtimeEvent.ERROR, aoErro);
      ws.addEventListener(RealtimeEvent.OPEN, reentrar);
      ws.addEventListener(RealtimeEvent.RECONNECTED, reentrar);
      await ws.connect();
      var recibo:Recibo = await ws.request("publicar", { texto: "olá" }, Recibo);
      trace(recibo.protocolo);
    }

    public function sair():void { ws.close(); }

    private function reentrar(e:RealtimeEvent):void { ws.send("entrar", { sala: "geral" }); }
    private function aoAviso(a:Aviso):void { trace(a.autor, a.texto); }
    private function aoErro(e:RealtimeEvent):void { trace(e.error.message); }
  }
}
```

## A API comum

| Membro | O que faz |
|---|---|
| `connect()` | abre; rejeita se a primeira conexão falhar (ela não é repetida) |
| `close()` | encerra de vez: para a reconexão, esvazia a fila, rejeita pedidos pendentes e remove os ouvintes de `on` |
| `state` | `RealtimeState.CLOSED`, `CONNECTING`, `OPEN` ou `RECONNECTING` |
| `on(nome, Classe, função)` | entrega a carga como instância de `Classe`; sem a classe, o JSON cru |
| `off(nome, função)` | remove; sem a função, remove todas do nome |
| `send(nome, objeto)` | codifica com `Json.encode` e envia |
| `request(nome, objeto, Classe)` | `Promise` com a resposta tipada |
| eventos | `OPEN`, `CLOSE`, `ERROR`, `RECONNECTING`, `RECONNECTED` (`RealtimeEvent`: `error`, `attempt`, `delay`) |

Uma mensagem que não decodifica, ou uma exceção num ouvinte, gera `ERROR` (com o `JsonError` e o caminho) sem derrubar a conexão nem os outros ouvintes. Sem ninguém ouvindo `ERROR`, vai para `console.error`.

### Queda e reconexão

Se a conexão cai sem `close()`, o cliente espera e tenta de novo, com espera crescente. Os ouvintes continuam registrados.

| Opção `reconnect` | Padrão |
|---|---|
| `initial`, `max` (ms) | 500, 30000 |
| `factor` | 2 |
| `jitter` (fração aleatória descontada) | 0.5 |
| `attempts` | 10 |

`reconnect: false` desliga. Esgotadas as tentativas, o estado vai para `CLOSED`, sai o evento `CLOSE` e, se havia mensagens na fila, um `ERROR` diz quantas não foram enviadas.

### Fila de envio

Antes da primeira conexão, conectando e reconectando, `send` e `request` guardam a mensagem (padrão: até 100, opção `queue`). Fila cheia lança `RealtimeError`. Se o `connect()` falha, a fila é descartada: os `request` rejeitam e um `ERROR` diz quantas mensagens não foram enviadas. `OPEN` e `RECONNECTED` são despachados **antes** de a fila sair, para você se autenticar ou reentrar em salas primeiro (envie dentro do ouvinte, sem esperar nada antes). Depois de `close()` ou de esgotar as tentativas, `send` lança erro até um novo `connect()`. Com `queue: false`, enviar fora de `OPEN` lança erro.

### `request`

O prazo (opção `timeout`, padrão 30000 ms) conta desde a chamada, inclusive o tempo na fila. Se a conexão cai com o pedido já enviado, a promessa rejeita e **nada é reenviado**: o servidor pode ter processado. O erro é um `RealtimeError`, com `kind` `"timeout"`, `"queda"`, `"fechado"`, `"fila"` ou `"servidor"`.

## WebSocket: o combinado com o servidor

Cada mensagem é um texto JSON `{ "type": nome, "data": carga, "id": opcional }`.

- `request` manda um `id`. **O servidor precisa devolver o mesmo `id`** na resposta; ela não vai para `on`. Para recusar, responda `{ "id": ..., "error": "motivo" }`.
- Os nomes das chaves mudam com a opção `envelope`; o formato inteiro, com `codec`.

```actionscript
package sala {
  import stagescript.net.WebSocketClient;

  public class Opcoes {
    private var token:String = "abc";
    public var ws:WebSocketClient = new WebSocketClient(endereco, {
      envelope: { type: "evento", data: "corpo" },
      heartbeat: { interval: 15000, timeout: 5000 },
      reconnect: { attempts: 20 },
      queue: 500
    });

    private function endereco():String { return "wss://exemplo.com/ws?token=" + token; }
  }
}
```

O navegador não deixa definir cabeçalhos em WebSocket, por isso o token costuma ir na URL; a função é chamada a cada tentativa. O **heartbeat** é uma mensagem sua (padrão `{ "type": "ping" }`), porque a API do navegador não expõe ping/pong: qualquer mensagem recebida conta como sinal de vida, e sem nenhuma no prazo o cliente solta a conexão e reconecta.

## SignalR

`SignalRClient` fala com um hub do ASP.NET Core usando a biblioteca oficial, que é uma dependência **opcional**:

```bash
npm install @microsoft/signalr
```

```actionscript
package sala {
  import stagescript.net.SignalRClient;

  public class Hub {
    private var hub:SignalRClient = new SignalRClient("https://exemplo.com/sala", { accessToken: token });

    public async function entrar():void {
      hub.on("Aviso", Aviso, aoAviso);
      await hub.connect();
      var recibo:Recibo = await hub.request("Publicar", { texto: "olá" }, Recibo);
      var outro:Recibo = await hub.invoke("Enviar", ["ana", "olá"], Recibo);
      trace(recibo.protocolo, outro.protocolo);
    }

    private function token():String { return "abc"; }
    private function aoAviso(a:Aviso):void { trace(a.texto); }
  }
}
```

Importe pelo nome: `import stagescript.net.*` não traz o `SignalRClient`. Em TypeScript, `import { SignalRClient } from "stagescript/signalr"`.

| Nossa API | No hub |
|---|---|
| `on(nome, ...)` | método que o servidor chama no cliente (o primeiro argumento é decodificado; os demais chegam crus) |
| `send(nome, objeto)` | invocação sem resposta, com zero ou um argumento |
| `request(nome, objeto, Classe)` | invocação com resultado, com zero ou um argumento |
| `invoke(nome, args, Classe)` | invocação com vários argumentos (só no `SignalRClient`) |
| `accessToken` | função, pode ser assíncrona |

A reconexão é a da biblioteca, com a nossa espera (`reconnect`). O heartbeat também é o dela.

- **Quando o servidor encerra de propósito** (`Context.Abort()`, por exemplo), não há reconexão: o estado vai para `CLOSED`, com o evento `CLOSE`.
- **Grupos:** depois de reconectar, a conexão é nova para o servidor. Reentre nos grupos em `RECONNECTED`.
- Não há streaming, MessagePack, retomada com estado nem resposta do cliente a uma invocação do servidor.

### Com `<script src>`

Use o artefato IIFE, que aproveita o runtime da página em vez de criar um segundo, nesta ordem:

```html
<script type="text/stagescript" src="Main.sts" data-target="page" sts-config="sts.config.json"></script>
<script src="node_modules/@microsoft/signalr/dist/browser/signalr.min.js"></script>
<script src="dist/stagescript.browser.js"></script>
<script src="dist/stagescript.signalr.iife.js"></script>
```

```json
{ "globals": { "stagescript/signalr": "StageScriptSignalR" } }
```

Não misture `dist/stagescript.signalr.js` (módulo ES) com `stagescript.browser.js`: ele importaria uma segunda cópia do runtime, com outro registro de classes.

## Limites

- **Não há garantia de entrega:** mensagens em trânsito na queda podem se perder.
- Cada aba abre a própria conexão.
- A primeira conexão não tem prazo próprio: vale o do navegador.
- Um ouvinte novo com o mesmo nome e a mesma função não é registrado duas vezes.
