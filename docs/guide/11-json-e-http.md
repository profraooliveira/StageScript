# JSON tipado e HttpClient

Do servidor saem objetos soltos. `Json` e `HttpClient` (pacote `stagescript.net`) devolvem **instâncias das suas classes**: os métodos existem, `is` funciona, e você não escreve conversão nem validação.

## Um modelo

```actionscript
package loja {
  public class Item {
    public var nome:String;
    public var preco:Number;
    public var quantidade:int = 1;
    public function subtotal():Number { return preco * quantidade; }
  }
}
```

```actionscript
package loja {
  public class Pedido {
    public var id:int;
    [Json(name="created_at", required)] public var criadoEm:Date;
    public var itens:Vector.<Item>;
    [Transient] public var selecionado:Boolean;

    public function total():Number {
      var soma:Number = 0;
      for each (var item:Item in itens) soma += item.subtotal();
      return soma;
    }
  }
}
```

O compilador lê os tipos declarados e gera a tabela de campos. Você não registra nada.

## `Json.decode` e `Json.encode`

```actionscript
package loja {
  import stagescript.net.Json;
  import stagescript.net.JsonError;

  public class ExemploJson {
    public function ler(texto:String):Number {
      try {
        var pedido:Pedido = Json.decode(texto, Pedido);
        trace(Json.encode(pedido));
        return pedido.total();
      } catch (e:JsonError) {
        // ex.: itens[2].preco: esperado Number, veio String
        trace(e.message, e.path, e.expected, e.received);
      }
      return 0;
    }

    public function lerLista(texto:String):Vector.<Pedido> {
      return Json.decodeList(texto, Pedido, { tolerant: true });
    }
  }
}
```

`decode` aceita texto JSON ou um objeto já interpretado. Um `String` é sempre tratado como texto JSON.

### O que entra

| Membro | Entra? |
|---|---|
| `public var` | sim |
| `private`, `protected`, sem modificador | só com `[Json]` |
| `static`, `const` | não |
| `get`/`set` | só com `[Json]`; um `get` sozinho vai apenas no `encode` |
| `[Transient]` | não |

| Metadado | Efeito |
|---|---|
| `[Json(name="x")]` | nome no JSON, nos dois sentidos |
| `[Json(required)]` | a falta no JSON é erro, mesmo no modo tolerante |
| `[Json]` num campo não público ou num `get`/`set` | inclui |
| `[Json]` na classe | gera a tabela mesmo sem uso visível pelo compilador |
| `[Transient]` | exclui |

### Modo estrito e tolerante

| Campo | Estrito (padrão) | `{ tolerant: true }` |
|---|---|---|
| `Number` | número; `null` vira `NaN` | `"12"` vira `12` |
| `int`, `uint` | inteiro dentro da faixa | coerção da linguagem (`12.7` vira `12`) |
| `Boolean` | `true`/`false` | `1`, `0`, `"true"`, `"false"` |
| `String` | texto ou `null` | número e booleano viram texto |
| `Date` | ISO 8601, milissegundos ou `null` | igual; inválido fica no valor padrão |
| classe, `Vector`, `Array` | objeto ou lista, ou `null` | tipo errado fica no valor padrão |

No modo tolerante, cada desvio gera um aviso (`onWarning`, ou `console.warn`). Campos a mais no JSON são ignorados; uma classe `dynamic` os recebe, sem sobrescrever membros que ela já tem. Campos ausentes ficam com o valor padrão da classe.

### Classes escritas em TypeScript

Elas não passam pelo compilador; registre a tabela uma vez:

```ts
import { Json } from "stagescript";

Json.register(Ponto, { x: "Number", itens: [Item], dono: () => Dono, em: { type: "Date", name: "created_at", required: true } });
```

Use arrow function (`() => Dono`) quando a classe ainda não existe no momento do registro.

## `HttpClient`

```actionscript
package loja {
  import stagescript.net.HttpClient;
  import stagescript.net.HttpError;
  import stagescript.net.NetError;

  public class ApiLoja {
    private var api:HttpClient = new HttpClient("https://exemplo.com/api", { timeout: 10000 });

    public async function pedido(id:int):Pedido {
      // tipado sem cast
      return await api.get("pedidos/" + id, Pedido);
    }

    public async function listar():Vector.<Pedido> {
      return await api.getList("pedidos", Pedido, { query: { pagina: 1 } });
    }

    public async function criar(pedido:Pedido):void {
      try {
        var salvo:Pedido = await api.post("pedidos", pedido, Pedido);
        trace(salvo.id);
      } catch (e:HttpError) {
        trace(e.status, e.body);
      } catch (e:NetError) {
        if (e.kind == NetError.TIMEOUT) trace("demorou demais");
        else trace(e.message);
      }
    }
  }
}
```

`HttpError` estende `NetError`: capture `HttpError` primeiro.

| Erro | `kind` | Quando |
|---|---|---|
| `HttpError` | `"status"` | status fora de 200 a 299 (`status`, `statusText`, `body`) |
| `NetError` | `"timeout"`, `"cancelado"`, `"rede"` | a requisição não se completou (`url`, `method`, `cause`) |
| `JsonError` | | o corpo não pôde ser decodificado |

Verbos: `get`, `getList`, `post`, `put`, `patch`, `delete`. Sem classe, o resultado é o JSON cru (ou o texto, se a resposta não for JSON). Status 204 devolve `null`.

Instâncias, objetos e listas enviados passam por `Json.encode`. Texto, `FormData`, `Blob`, `ArrayBuffer`, `URLSearchParams` e `URLVariables` seguem como estão.

Opções, no cliente ou por chamada: `headers`, `query`, `timeout`, `credentials`, `signal` (um `AbortSignal`, para cancelar), `tolerant`, `onWarning`. O transporte é `fetch`, e pode ser trocado pela opção `fetch` do cliente (testes).

Com `baseUrl` definida, passar uma URL absoluta numa chamada é erro: assim um endereço vindo de dados não leva o seu cabeçalho de autenticação para outro servidor.

### Interceptadores

Rodam na ordem de registro e podem ser assíncronos. O `timeout` vale para eles: os de requisição dividem o prazo da tentativa com o envio, e os de resposta têm, juntos, outro prazo do mesmo tamanho (que inclui um `resend()` feito neles). Vencido esse prazo, `resend()` falha com `"timeout"` e não envia nada. Os de resposta rodam **antes** do exame de status, o que permite renovar um token no 401. `resend()` repete os interceptadores de requisição e o envio, não os de resposta.

```actionscript
package loja {
  import stagescript.net.HttpClient;
  import stagescript.net.HttpRequest;
  import stagescript.net.HttpResponse;

  public class Sessao {
    private var token:String = "";
    public var api:HttpClient = new HttpClient("https://exemplo.com/api");

    public function Sessao() {
      api.addRequestInterceptor(function(req:HttpRequest):void {
        req.headers["Authorization"] = "Bearer " + token;
      });
      api.addResponseInterceptor(async function(res:HttpResponse) {
        if (res.status != 401 || res.request.attempt > 1) return res;
        token = await renovar();
        return await res.request.resend();
      });
    }

    private async function renovar():String {
      var r:Object = await new HttpClient("https://exemplo.com").post("renovar");
      return r.token;
    }
  }
}
```

## Limites

- **Sem polimorfismo:** um campo `Animal` sempre vira `Animal`, nunca `Cachorro`.
- `Dictionary`, mapas tipados, enumerações e inteiros acima de 2^53 não são mapeados. `Array` sem tipo de elemento, `Object` e `*` chegam crus.
- Campo `Function` ou de interface só funciona se o valor for `null`; marque-o com `[Transient]`.
- Classes do runtime (`Point`, `Rectangle`...) não têm tabela. Use uma classe sua ou `Json.register`.
- O construtor da classe roda em cada `decode` e precisa funcionar sem argumentos.
- Data sem fuso (`2024-01-02T10:00:00`) é lida como hora local; só a data (`2024-01-02`) é lida como UTC. É a regra do JavaScript: envie com fuso.
- Os tipos são estruturais: uma classe pode ser atribuída a outra com os mesmos membros públicos.
- O compilador só gera tabela para as classes que chegam à API. Uma classe `.sts` usada **somente** por código TypeScript precisa de `[Json]`. Se o projeto passa à API um valor de tipo desconhecido (`Class`, `*`, `Object`), todas as classes que não herdam do runtime ganham tabela.
- Um `public static var` inicializado com `Json.decode` da própria classe roda antes de a tabela existir.
- Não há cache, repetição automática, progresso de upload nem Server-Sent Events. `URLLoader` é independente e não se mistura com o `HttpClient`.
