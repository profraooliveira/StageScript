import { Context3DProgramType } from "../display3D/Context3DProgramType";

/** Estado de amostragem declarado pelas flags de um `tex`. */
export interface AGALSampler {
  index: number;
  dimension: "2d" | "cube";
  filter: string;
  mipFilter: string;
  wrap: string;
  bias: number;
  /** flag `ignoresampler`: o estado vem só de `setSamplerStateAt`. */
  ignoreSampler: boolean;
}

/** Objeto opaco entregue a `Program3D.upload` (no Flash seria o ByteArray `agalcode`). */
export interface AGALProgram {
  readonly type: string;
  readonly source: string;
  readonly glsl: string;
  readonly samplers: readonly AGALSampler[];
}

interface Operand {
  reg: string;
  index: number;
  /** swizzle (fonte) ou máscara (destino); "" quando omitido */
  select: string;
  relative?: { reg: string; index: number; component: string; offset: number };
}

/** número de fontes de cada opcode do AGAL 1 (kil não tem destino) */
const SOURCES: Record<string, number> = {
  mov: 1, add: 2, sub: 2, mul: 2, div: 2, rcp: 1, min: 2, max: 2, frc: 1, sqt: 1, rsq: 1,
  pow: 2, log: 1, exp: 1, nrm: 1, sin: 1, cos: 1, crs: 2, dp3: 2, dp4: 2, abs: 1, neg: 1,
  sat: 1, m33: 2, m44: 2, m34: 2, kil: 1, tex: 2, sge: 2, slt: 2, sgn: 1, seq: 2, sne: 2,
};

const LIMITS: Record<string, number> = { va: 8, vc: 128, vt: 8, v: 8, fc: 28, ft: 8, fs: 8, op: 1, oc: 1 };

const OPERAND =
  /^(va|vc|vt|op|oc|fc|ft|fs|v)(\d*)(?:\[(va|vc|vt|v)(\d+)\.([xyzwrgba])(?:\+(\d+))?\])?(?:\.([xyzwrgba]{1,4}))?$/;

const toXyzw = (s: string): string => s.replace(/[rgba]/g, (c) => "xyzw"["rgba".indexOf(c)]!);

export class AGALMiniAssembler {
  /** Último programa montado (equivale ao `agalcode` do AS3). */
  agalcode: AGALProgram | null = null;
  /** Mensagem do último erro, ou "". */
  error = "";
  verbose: boolean;

  constructor(debugging = false) {
    this.verbose = debugging;
  }

  static assemble(programType: string, source: string): AGALProgram {
    return new AGALMiniAssembler().assemble(programType, source);
  }

  assemble(mode: string, source: string, version = 1, ignoreLimits = false): AGALProgram {
    this.agalcode = null;
    this.error = "";
    try {
      if (version !== 1) throw new Error("somente AGAL versão 1 é suportado");
      this.agalcode = translate(mode, source, ignoreLimits);
    } catch (e) {
      this.error = (e as Error).message;
      throw e;
    }
    if (this.verbose) console.log(this.agalcode.glsl);
    return this.agalcode;
  }
}

function translate(type: string, source: string, ignoreLimits: boolean): AGALProgram {
  const isVertex = type === Context3DProgramType.VERTEX;
  if (!isVertex && type !== Context3DProgramType.FRAGMENT) {
    throw new Error(`AGAL: tipo de programa inválido "${type}"`);
  }
  const used = new Map<string, Set<number>>();
  const samplers = new Map<number, AGALSampler>();
  const body: string[] = [];
  let indirectConstants = false;
  let line = 0;

  const fail = (message: string): never => {
    throw new Error(`AGAL (${type}) linha ${line}: ${message}`);
  };

  const use = (reg: string, index: number): void => {
    if (!ignoreLimits && index >= LIMITS[reg]!) fail(`registrador ${reg}${index} fora do limite`);
    let set = used.get(reg);
    if (!set) used.set(reg, (set = new Set()));
    set.add(index);
  };

  const parse = (text: string): Operand => {
    const m = OPERAND.exec(text.replace(/\s+/g, "").toLowerCase());
    if (!m) return fail(`operando inválido "${text.trim()}"`);
    const [, reg, index, rreg, rindex, rcomp, roffset, select] = m;
    const operand: Operand = { reg: reg!, index: Number(index || 0), select: toXyzw(select ?? "") };
    const allowed = isVertex ? ["va", "vc", "vt", "v", "op"] : ["fc", "ft", "fs", "v", "oc"];
    if (!allowed.includes(reg!)) fail(`registrador ${reg} não existe em programa ${type}`);
    if (rreg) {
      if (reg !== "vc") fail("endereçamento indireto só é permitido em vc");
      if (!["va", "vc", "vt"].includes(rreg)) fail(`registrador de índice inválido ${rreg}`);
      operand.relative = {
        reg: rreg,
        index: Number(rindex),
        component: toXyzw(rcomp!),
        offset: Number(roffset ?? 0) + operand.index,
      };
    } else if (!index && reg !== "op" && reg !== "oc") {
      fail(`falta o número do registrador em "${text.trim()}"`);
    }
    return operand;
  };

  /** expressão vec4 de uma fonte; `row` desloca o registrador (matrizes) */
  const read = (o: Operand, row = 0): string => {
    if (o.reg === "op" || o.reg === "oc" || o.reg === "fs" || (isVertex && o.reg === "v")) {
      fail(`registrador ${o.reg} não pode ser lido aqui`);
    }
    let base: string;
    const rel = o.relative;
    if (rel) {
      indirectConstants = true;
      use(rel.reg, rel.index);
      const addr = rel.reg === "vc" ? `vc[${rel.index}]` : `${rel.reg}${rel.index}`;
      const offset = rel.offset + row;
      base = `vc[int(floor(${addr}.${rel.component} + 0.001))${offset ? ` + ${offset}` : ""}]`;
    } else {
      const index = o.index + row;
      use(o.reg, index);
      base = o.reg === "vc" || o.reg === "fc" ? `${o.reg}[${index}]` : `${o.reg}${index}`;
    }
    if (!o.select || o.select === "xyzw") return base;
    // como no AGAL, o swizzle curto repete o último componente
    return `${base}.${o.select.padEnd(4, o.select[o.select.length - 1]!)}`;
  };

  const write = (dest: Operand, expr: string, xyzOnly: boolean): string => {
    const ok = isVertex ? ["vt", "op", "v"] : ["ft", "oc"];
    if (!ok.includes(dest.reg) || dest.relative) fail(`destino inválido ${dest.reg}`);
    use(dest.reg, dest.index);
    let mask = [..."xyzw"].filter((c) => !dest.select || dest.select.includes(c)).join("");
    if (xyzOnly) mask = mask.replace("w", "");
    if (!mask) fail("máscara de escrita vazia");
    const name = dest.reg === "op" || dest.reg === "oc" ? `sts_${dest.reg}` : `${dest.reg}${dest.index}`;
    return mask === "xyzw" ? `${name} = ${expr};` : `${name}.${mask} = (${expr}).${mask};`;
  };

  const sample = (coord: Operand, sampler: Operand, flags: string): string => {
    if (isVertex) fail("tex só existe em programas de fragmento");
    if (sampler.reg !== "fs") fail("a segunda fonte do tex deve ser fs<n>");
    use("fs", sampler.index);
    const state: AGALSampler = {
      index: sampler.index, dimension: "2d", filter: "nearest", mipFilter: "mipnone",
      wrap: "clamp", bias: 0, ignoreSampler: false,
    };
    for (const flag of flags.split(",").map((f) => f.trim().toLowerCase()).filter(Boolean)) {
      if (flag === "2d" || flag === "cube") state.dimension = flag;
      else if (/^(nearest|linear|anisotropic(2|4|8|16)x)$/.test(flag)) state.filter = flag;
      else if (flag === "mipnone" || flag === "nomip") state.mipFilter = "mipnone";
      else if (flag === "mipnearest" || flag === "miplinear") state.mipFilter = flag;
      else if (flag === "clamp" || flag === "repeat") state.wrap = flag;
      else if (flag === "wrap") state.wrap = "repeat";
      else if (flag === "clamp_u_repeat_v" || flag === "repeat_u_clamp_v") state.wrap = flag;
      else if (flag === "ignoresampler") state.ignoreSampler = true;
      else if (/^-?\d*\.?\d+$/.test(flag)) state.bias = Number(flag);
      // formato da textura: resolvido pelo upload, não pelo shader
      else if (!/^(rgba|bgra|dxt1|dxt5|compressed|compressedalpha)$/.test(flag)) fail(`flag de tex desconhecida "${flag}"`);
    }
    const previous = samplers.get(sampler.index);
    if (previous && previous.dimension !== state.dimension) fail(`fs${sampler.index} usado como 2d e cube`);
    samplers.set(sampler.index, state);
    const bias = state.bias ? `, ${state.bias.toFixed(4)}` : "";
    const uv = read(coord);
    return state.dimension === "cube"
      ? `textureCube(fs${sampler.index}, (${uv}).xyz${bias})`
      : `texture2D(fs${sampler.index}, (${uv}).xy${bias})`;
  };

  for (const raw of source.split(/\r\n|\r|\n/)) {
    line++;
    let text = raw.replace(/\/\/.*$/, "").trim();
    if (!text) continue;
    let flags = "";
    text = text.replace(/<([^>]*)>/, (_, f: string) => ((flags = f), "")).trim();
    const [, name = "", rest = ""] = /^(\S+)\s*(.*)$/.exec(text) ?? [];
    const op = name.toLowerCase();
    const arity = SOURCES[op];
    if (arity === undefined) fail(`opcode desconhecido "${name}"`);
    const operands = rest.split(",").map(parse);
    const expected = op === "kil" ? 1 : arity! + 1;
    if (operands.length !== expected) fail(`${op} espera ${expected} operandos`);

    if (op === "kil") {
      if (isVertex) fail("kil só existe em programas de fragmento");
      const s = operands[0]!;
      body.push(`if ((${read(s)}).x < 0.0) discard;`);
      continue;
    }

    const [dest, s1, s2] = operands as [Operand, Operand, Operand];
    let expr: string;
    let xyzOnly = false;
    if (op === "tex") {
      expr = sample(s1, s2, flags);
    } else if (op === "m33" || op === "m34" || op === "m44") {
      const a = read(s1);
      const rows = op === "m44" ? 4 : 3;
      const dots = Array.from({ length: rows }, (_, i) =>
        op === "m33" ? `dot((${a}).xyz, (${read(s2, i)}).xyz)` : `dot(${a}, ${read(s2, i)})`,
      );
      xyzOnly = rows === 3;
      if (xyzOnly) dots.push("0.0");
      expr = `vec4(${dots.join(", ")})`;
    } else {
      const a = read(s1);
      const b = arity === 2 ? read(s2) : "";
      switch (op) {
        case "mov": expr = a; break;
        case "add": expr = `${a} + ${b}`; break;
        case "sub": expr = `${a} - ${b}`; break;
        case "mul": expr = `${a} * ${b}`; break;
        case "div": expr = `${a} / ${b}`; break;
        case "rcp": expr = `vec4(1.0) / ${a}`; break;
        case "min": case "max": case "pow": expr = `${op}(${a}, ${b})`; break;
        case "frc": expr = `fract(${a})`; break;
        case "sqt": expr = `sqrt(${a})`; break;
        case "rsq": expr = `inversesqrt(${a})`; break;
        case "log": expr = `log2(${a})`; break;
        case "exp": expr = `exp2(${a})`; break;
        case "sin": case "cos": case "abs": expr = `${op}(${a})`; break;
        case "sgn": expr = `sign(${a})`; break;
        case "neg": expr = `-(${a})`; break;
        case "sat": expr = `clamp(${a}, 0.0, 1.0)`; break;
        case "nrm": expr = `vec4(normalize((${a}).xyz), 0.0)`; xyzOnly = true; break;
        case "crs": expr = `vec4(cross((${a}).xyz, (${b}).xyz), 0.0)`; xyzOnly = true; break;
        case "dp3": expr = `vec4(dot((${a}).xyz, (${b}).xyz))`; break;
        case "dp4": expr = `vec4(dot(${a}, ${b}))`; break;
        case "sge": expr = `vec4(greaterThanEqual(${a}, ${b}))`; break;
        case "slt": expr = `vec4(lessThan(${a}, ${b}))`; break;
        case "seq": expr = `vec4(equal(${a}, ${b}))`; break;
        case "sne": expr = `vec4(notEqual(${a}, ${b}))`; break;
        default: expr = fail(`opcode não implementado "${op}"`);
      }
    }
    body.push(write(dest, expr, xyzOnly));
  }

  const indices = (reg: string): number[] => [...(used.get(reg) ?? [])].sort((a, b) => a - b);
  const arraySize = (reg: string): number => {
    const list = indices(reg);
    return list.length ? list[list.length - 1]! + 1 : 0;
  };

  const header: string[] = [];
  const locals: string[] = [];
  if (isVertex) {
    header.push("precision highp float;");
    for (const i of indices("va")) header.push(`attribute vec4 va${i};`);
    const vc = indirectConstants ? LIMITS.vc! : arraySize("vc");
    if (vc) header.push(`uniform vec4 vc[${vc}];`);
    header.push("uniform float sts_yflip;");
    locals.push("vec4 sts_op = vec4(0.0);");
    for (const i of indices("vt")) locals.push(`vec4 vt${i} = vec4(0.0);`);
    for (const i of indices("v")) locals.push(`v${i} = vec4(0.0);`);
    // Flash: z do clip-space em 0..w; GL: -w..w
    body.push("gl_Position = vec4(sts_op.x, sts_op.y * sts_yflip, sts_op.z * 2.0 - sts_op.w, sts_op.w);");
  } else {
    header.push("#ifdef GL_FRAGMENT_PRECISION_HIGH", "precision highp float;", "#else", "precision mediump float;", "#endif");
    const fc = arraySize("fc");
    if (fc) header.push(`uniform vec4 fc[${fc}];`);
    for (const i of indices("fs")) {
      header.push(`uniform ${samplers.get(i)!.dimension === "cube" ? "samplerCube" : "sampler2D"} fs${i};`);
    }
    locals.push("vec4 sts_oc = vec4(0.0);");
    for (const i of indices("ft")) locals.push(`vec4 ft${i} = vec4(0.0);`);
    body.push("gl_FragColor = sts_oc;");
  }
  for (const i of indices("v")) header.push(`varying vec4 v${i};`);

  const glsl = [...header, "void main() {", ...[...locals, ...body].map((l) => `  ${l}`), "}", ""].join("\n");
  return { type, source, glsl, samplers: [...samplers.values()].sort((a, b) => a.index - b.index) };
}
