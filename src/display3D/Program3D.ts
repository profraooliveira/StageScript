import type { AGALProgram, AGALSampler } from "../utils3D/AGALMiniAssembler";
import type { Context3D } from "./Context3D";

export class Program3D {
  /** @internal */
  _program: WebGLProgram | null = null;
  /** @internal */
  _vc: WebGLUniformLocation | null = null;
  /** @internal */
  _fc: WebGLUniformLocation | null = null;
  /** @internal */
  _yflip: WebGLUniformLocation | null = null;
  /** @internal número de registradores vec4 declarados em cada array */
  _vcCount = 0;
  /** @internal */
  _fcCount = 0;
  /** @internal */
  _samplers: readonly AGALSampler[] = [];
  /** @internal */
  _samplerLocations: (WebGLUniformLocation | null)[] = [];
  private _disposed = false;

  /** @internal Use `Context3D.createProgram`. */
  constructor(/** @internal */ readonly _context: Context3D) {}

  upload(vertexProgram: AGALProgram, fragmentProgram: AGALProgram): void {
    if (vertexProgram?.type !== "vertex" || fragmentProgram?.type !== "fragment") {
      throw new Error("Program3D.upload espera um programa de vértice e um de fragmento, nesta ordem");
    }
    this._link(vertexProgram.glsl, fragmentProgram.glsl, fragmentProgram.samplers);
  }

  /**
   * Extensão (não existe no AS3): GLSL ES direto, com os nomes `va0..`, `vc[]`, `fc[]`, `fs0..`.
   * `gl_Position` segue a convenção do GL (z em -w..w).
   */
  uploadGLSL(vertexSource: string, fragmentSource: string): void {
    const vertex =
      vertexSource.replace(/void\s+main\s*\(/, "void sts_userMain(") +
      "\nuniform float sts_yflip;\nvoid main() { sts_userMain(); gl_Position.y *= sts_yflip; }\n";
    const samplers: AGALSampler[] = [];
    for (const m of fragmentSource.matchAll(/uniform\s+(?:\w+p\s+)?sampler(2D|Cube)\s+fs(\d+)/g)) {
      samplers.push({
        index: Number(m[2]), dimension: m[1] === "Cube" ? "cube" : "2d", filter: "nearest",
        mipFilter: "mipnone", wrap: "clamp", bias: 0, ignoreSampler: true,
      });
    }
    this._link(vertex, fragmentSource, samplers);
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    if (this._program) this._context._gl.deleteProgram(this._program);
    this._program = null;
    this._context._release(this);
  }

  private _link(vertexSource: string, fragmentSource: string, samplers: readonly AGALSampler[]): void {
    if (this._disposed) throw new Error("Program3D já foi descartado");
    const gl = this._context._gl;
    const compile = (type: number, source: string): WebGLShader => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`Falha ao compilar shader: ${log}\n${source}`);
      }
      return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, vertexSource);
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    for (let i = 0; i < 8; i++) gl.bindAttribLocation(program, i, `va${i}`);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Falha ao ligar o programa: ${log}`);
    }
    if (this._program) gl.deleteProgram(this._program);
    this._program = program;

    const size = (source: string, name: string): number =>
      Number(new RegExp(`uniform\\s+(?:\\w+p\\s+)?vec4\\s+${name}\\s*\\[\\s*(\\d+)`).exec(source)?.[1] ?? 0);
    this._vcCount = size(vertexSource, "vc");
    this._fcCount = size(fragmentSource, "fc");
    this._vc = this._vcCount ? gl.getUniformLocation(program, "vc") : null;
    this._fc = this._fcCount ? gl.getUniformLocation(program, "fc") : null;
    this._yflip = gl.getUniformLocation(program, "sts_yflip");
    this._samplers = samplers;
    this._samplerLocations = samplers.map((s) => gl.getUniformLocation(program, `fs${s.index}`));
    this._context._programChanged(this);
  }
}
