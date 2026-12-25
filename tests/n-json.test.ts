/** `Json` com tabelas registradas à mão. */
import { describe, expect, it, vi } from "vitest";
import { __json, Json, JsonError } from "../src/index";

class Usuario {
  id = 0;
  nome: string | null = null;
  ativo = false;
  saldo = NaN;
  cota = 0;
  criadoEm: Date | null = null;
  saudar() {
    return `oi ${this.nome}`;
  }
}
class Item {
  total = NaN;
  dono: Usuario | null = null;
}
class Pedido {
  cliente: Usuario | null = null;
  itens: Item[] | null = null;
  grade: number[][] | null = null;
  datas: Date[] | null = null;
  livre: unknown = null;
  lista: unknown[] | null = null;
}
Json.register(Usuario, {
  id: "int",
  nome: "String",
  ativo: "Boolean",
  saldo: "Number",
  cota: "uint",
  criadoEm: { type: "Date", name: "created_at" },
});
Json.register(Item, { total: "Number", dono: () => Usuario });
Json.register(Pedido, {
  cliente: Usuario,
  itens: [Item],
  grade: [["int"]],
  datas: ["Date"],
  livre: "*",
  lista: "Array",
});

function failure(run: () => unknown): JsonError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(JsonError);
    return error as JsonError;
  }
  throw new Error("não lançou");
}

describe("Json.decode", () => {
  it("texto ou objeto vira instância, com métodos", () => {
    for (const data of ['{"id":1,"nome":"Ana"}', { id: 1, nome: "Ana" }]) {
      const u = Json.decode(data, Usuario);
      expect(u).toBeInstanceOf(Usuario);
      expect(u.saudar()).toBe("oi Ana");
    }
  });

  it("aninhados e listas, em qualquer profundidade", () => {
    const p = Json.decode(
      { cliente: { id: 2 }, itens: [{ total: 1, dono: { id: 3 } }, null], grade: [[1, 2]], datas: ["2024-01-02"] },
      Pedido,
    );
    expect(p.cliente).toBeInstanceOf(Usuario);
    expect(p.itens![0]).toBeInstanceOf(Item);
    expect(p.itens![0]!.dono).toBeInstanceOf(Usuario);
    expect(p.itens![1]).toBeNull();
    expect(p.grade).toEqual([[1, 2]]);
    expect(p.datas![0]).toBeInstanceOf(Date);
  });

  it("Date aceita ISO 8601 e milissegundos; recusa o resto", () => {
    const iso = "2024-03-05T10:20:30.000Z";
    expect(Json.decode({ created_at: iso }, Usuario).criadoEm!.toISOString()).toBe(iso);
    expect(Json.decode({ created_at: Date.parse(iso) }, Usuario).criadoEm!.toISOString()).toBe(iso);
    expect(Json.decode({ created_at: null }, Usuario).criadoEm).toBeNull();
    for (const bad of ["ontem", "2024-02-30", "03/05/2024", true]) {
      expect(failure(() => Json.decode({ created_at: bad }, Usuario)).path).toBe("created_at");
    }
  });

  it("int/uint fracionário, fora da faixa ou não numérico é erro no estrito", () => {
    expect(Json.decode({ id: -5, cota: 4294967295 }, Usuario)).toMatchObject({ id: -5, cota: 4294967295 });
    for (const data of [{ id: 12.7 }, { id: 3000000000 }, { cota: -1 }, { id: "1" }, { id: null }, { ativo: null }]) {
      expect(failure(() => Json.decode(data, Usuario)).path).toBe(Object.keys(data)[0]);
    }
  });

  it("extras ignorados, ausentes ficam no padrão, required é erro", () => {
    const u = Json.decode({ outro: 1 }, Usuario);
    expect(u).not.toHaveProperty("outro");
    expect([u.id, u.nome, u.ativo, u.saldo]).toEqual([0, null, false, NaN]);
    class R {
      a = 0;
    }
    Json.register(R, { a: { type: "int", required: true } });
    for (const options of [undefined, { tolerant: true }]) {
      expect(failure(() => Json.decode({}, R, options)).message).toBe("a: campo obrigatório ausente");
    }
  });

  it("classe dynamic recebe os extras, sem sobrescrever membros nem o protótipo", () => {
    class Livre {
      a = 0;
      segredo = "s";
      metodo() {
        return 1;
      }
    }
    __json(Livre, [["a", "i"]], 1);
    const o: any = Json.decode('{"a":1,"x":2,"segredo":"invadido","metodo":3,"__proto__":{"y":1}}', Livre);
    expect(o.x).toBe(2);
    expect(o.segredo).toBe("s");
    expect(o.metodo()).toBe(1);
    expect(o.y).toBeUndefined();
    expect(o).toBeInstanceOf(Livre);
    // ida e volta leva os extras, não os membros fora da tabela
    expect(JSON.parse(Json.encode(o))).toEqual({ a: 1, x: 2 });
  });

  it("erro com caminho completo, esperado e recebido", () => {
    const data = { itens: [{}, {}, { total: "10" }] };
    const error = failure(() => Json.decode(data, Pedido));
    expect(error.message).toBe("itens[2].total: esperado Number, veio String");
    expect([error.path, error.expected, error.received]).toEqual(["itens[2].total", "Number", "String"]);
    expect(failure(() => Json.decode({ cliente: [] }, Pedido)).message).toBe("cliente: esperado Usuario, veio Array");
    expect(failure(() => Json.decode({ lista: {} }, Pedido)).path).toBe("lista");
    expect(failure(() => Json.decode("null", Pedido)).received).toBe("null");
    expect(failure(() => Json.decode("{", Pedido, { tolerant: true })).message).toContain("JSON válido");
  });

  it("tolerante converte, mantém o padrão, avisa e não lança", () => {
    const warnings: JsonError[] = [];
    const options = { tolerant: true, onWarning: (w: JsonError) => warnings.push(w) };
    const u = Json.decode({ id: "12", ativo: 1, saldo: "x", cota: 3.9, nome: 5, created_at: "?" }, Usuario, options);
    expect(u).toMatchObject({ id: 12, ativo: true, saldo: NaN, cota: 3, nome: "5", criadoEm: null });
    expect(warnings.map((w) => w.path)).toEqual(["id", "nome", "ativo", "saldo", "cota", "created_at"]);
    expect(Json.decode({ cliente: 3, grade: [["a"]] }, Pedido, options)).toMatchObject({ cliente: null, grade: [[0]] });
    expect(Json.decode("3", Usuario, options)).toBeNull();
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    Json.decode({ ativo: 0 }, Usuario, { tolerant: true });
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("decodeList; raiz que não é lista é erro", () => {
    const list = Json.decodeList('[{"id":1},{"id":2}]', Usuario);
    expect(list.map((u) => [u instanceof Usuario, u.id])).toEqual([[true, 1], [true, 2]]);
    expect(failure(() => Json.decodeList("{}", Usuario)).message).toBe("(raiz): esperado Array, veio Object");
    expect(failure(() => Json.decodeList("{}", Usuario, { tolerant: true })).expected).toBe("Array");
  });

  it("sem tabela e com construtor que falha, o erro diz o que fazer", () => {
    class Sem {}
    expect(failure(() => Json.decode({}, Sem)).message).toContain("marque a classe com [Json] ou use Json.register");
    class Quebra {
      constructor() {
        throw new Error("pum");
      }
    }
    Json.register(Quebra, {});
    class Fora {
      q: Quebra | null = null;
    }
    Json.register(Fora, { q: Quebra });
    expect(failure(() => Json.decode({ q: {} }, Fora)).message).toBe("q: o construtor de Quebra falhou: pum");
  });
});

describe("Json.encode", () => {
  it("ida e volta, com NaN, datas e nomes trocados", () => {
    const u = Json.decode({ id: 1, nome: "Ana", ativo: true, created_at: "2024-01-01T00:00:00.000Z" }, Usuario);
    const text = Json.encode(u);
    expect(JSON.parse(text)).toEqual({ id: 1, nome: "Ana", ativo: true, saldo: null, cota: 0, created_at: "2024-01-01T00:00:00.000Z" });
    expect(Json.decode(text, Usuario)).toEqual(u);
    expect(Json.encode({ a: [u], b: undefined, c: null })).toContain('"created_at"');
    expect(Json.toObject([1, "a", null])).toEqual([1, "a", null]);
  });

  it("herança junta as tabelas", () => {
    class Admin extends Usuario {
      nivel = 0;
    }
    expect(failure(() => Json.encode(new Admin())).message).toContain("Admin não tem tabela");
    Json.register(Admin, { nivel: "int" });
    const a = Json.decode({ id: 1, nivel: 2 }, Admin);
    expect(Json.toObject(a)).toMatchObject({ id: 1, nivel: 2 });
  });

  it("ciclo é erro claro; repetição sem ciclo passa", () => {
    const u = new Usuario();
    const p = new Pedido();
    p.cliente = u;
    p.livre = [u, u];
    expect(() => Json.encode(p)).not.toThrow();
    p.livre = { volta: p };
    expect(failure(() => Json.encode(p)).message).toBe("livre.volta: referência circular em livre.volta");
  });

  it("valores impossíveis são erro com caminho", () => {
    expect(failure(() => Json.encode({ a: [Infinity] })).path).toBe("a[0]");
    expect(failure(() => Json.encode({ f: () => 1 })).path).toBe("f");
    expect(failure(() => Json.encode({ m: new Map() })).message).toContain("Map não tem tabela");
    class F {
      f: unknown = null;
    }
    __json(F, [["f", "x"]]);
    expect(Json.encode(new F())).toBe('{"f":null}');
    const o = new F();
    o.f = {};
    expect(failure(() => Json.encode(o)).message).toContain("[Transient]");
    expect(failure(() => Json.decode({ f: 1 }, F)).message).toContain("[Transient]");
  });
});
