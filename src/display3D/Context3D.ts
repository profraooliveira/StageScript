import { EventDispatcher } from "../events/EventDispatcher";
import type { Matrix3D } from "../geom/Matrix3D";
import type { Rectangle } from "../geom/Rectangle";
import { Context3DBlendFactor } from "./Context3DBlendFactor";
import { Context3DClearMask } from "./Context3DClearMask";
import { Context3DCompareMode } from "./Context3DCompareMode";
import { Context3DMipFilter } from "./Context3DMipFilter";
import { Context3DProfile } from "./Context3DProfile";
import { Context3DProgramType } from "./Context3DProgramType";
import { Context3DTextureFilter } from "./Context3DTextureFilter";
import { Context3DTextureFormat } from "./Context3DTextureFormat";
import { Context3DTriangleFace } from "./Context3DTriangleFace";
import { Context3DVertexBufferFormat } from "./Context3DVertexBufferFormat";
import { Context3DWrapMode } from "./Context3DWrapMode";
import { IndexBuffer3D } from "./IndexBuffer3D";
import { Program3D } from "./Program3D";
import { VertexBuffer3D } from "./VertexBuffer3D";
import { CubeTexture } from "./textures/CubeTexture";
import { Texture } from "./textures/Texture";
import type { TextureBase } from "./textures/TextureBase";

const MAX_VERTEX_CONSTANTS = 128;
const MAX_FRAGMENT_CONSTANTS = 28;
const MAX_TEXTURE_SIZE = 4096;

interface SamplerState {
  wrap: string;
  filter: string;
  mipFilter: string;
}

interface Resource {
  dispose(): void;
}

export class Context3D extends EventDispatcher {
  enableErrorChecking = false;

  /** @internal */
  readonly _gl: WebGLRenderingContext;
  /** @internal ganchos usados pelo Stage3D */
  _onConfigure: ((width: number, height: number) => void) | null = null;
  /** @internal */
  _onPresent: (() => void) | null = null;
  /** @internal */
  _onDispose: ((recreate: boolean) => void) | null = null;

  private _resources = new Set<Resource>();
  private _disposed = false;
  private _program: Program3D | null = null;
  private _vertexConstants = new Float32Array(MAX_VERTEX_CONSTANTS * 4);
  private _fragmentConstants = new Float32Array(MAX_FRAGMENT_CONSTANTS * 4);
  private _textures: (TextureBase | null)[] = new Array(8).fill(null);
  private _samplerStates: SamplerState[] = Array.from({ length: 8 }, () => ({
    wrap: Context3DWrapMode.CLAMP,
    filter: Context3DTextureFilter.NEAREST,
    mipFilter: Context3DMipFilter.MIPNONE,
  }));
  private _backBufferWidth = 0;
  private _backBufferHeight = 0;
  private _backBufferDepth = true;
  private _renderTexture: TextureBase | null = null;
  private _scissor: { x: number; y: number; width: number; height: number } | null = null;
  private _culling: string = Context3DTriangleFace.NONE;
  private _depthMask = true;
  private _colorMask: [boolean, boolean, boolean, boolean] = [true, true, true, true];

  constructor(gl: WebGLRenderingContext) {
    super();
    this._gl = gl;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    this._applyCulling();
  }

  get driverInfo(): string {
    if (this._disposed) return "Disposed";
    return `WebGL ${String(this._gl.getParameter(this._gl.RENDERER) ?? "")}`.trim();
  }

  get profile(): string {
    return Context3DProfile.BASELINE;
  }

  get backBufferWidth(): number {
    return this._backBufferWidth;
  }

  get backBufferHeight(): number {
    return this._backBufferHeight;
  }

  configureBackBuffer(width: number, height: number, antiAlias: number, enableDepthAndStencil = true, wantsBestResolution = false): void {
    this._check();
    if (!(width >= 32 && height >= 32 && width <= MAX_TEXTURE_SIZE && height <= MAX_TEXTURE_SIZE)) {
      throw new RangeError(`Back buffer deve ter entre 32 e ${MAX_TEXTURE_SIZE} pixels por lado`);
    }
    if (antiAlias < 0) throw new RangeError("antiAlias inválido");
    // o antialias do WebGL é fixado na criação do contexto; o valor pedido não muda nada
    const scale = wantsBestResolution && typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    this._backBufferWidth = Math.floor(width * scale);
    this._backBufferHeight = Math.floor(height * scale);
    this._backBufferDepth = enableDepthAndStencil;
    const canvas = this._gl.canvas as { width: number; height: number } | undefined;
    if (canvas) {
      canvas.width = this._backBufferWidth;
      canvas.height = this._backBufferHeight;
    }
    if (!this._renderTexture) this.setRenderToBackBuffer();
    this._onConfigure?.(width, height);
  }

  clear(red = 0, green = 0, blue = 0, alpha = 1, depth = 1, stencil = 0, mask: number = Context3DClearMask.ALL): void {
    this._check();
    const gl = this._gl;
    // no Flash o clear ignora scissor e máscaras de escrita
    if (this._scissor) gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(red, green, blue, alpha);
    gl.clearDepth(depth);
    gl.clearStencil(stencil);
    let bits = 0;
    if (mask & Context3DClearMask.COLOR) bits |= gl.COLOR_BUFFER_BIT;
    if (mask & Context3DClearMask.DEPTH) bits |= gl.DEPTH_BUFFER_BIT;
    if (mask & Context3DClearMask.STENCIL) bits |= gl.STENCIL_BUFFER_BIT;
    gl.clear(bits);
    gl.colorMask(...this._colorMask);
    gl.depthMask(this._depthMask);
    if (this._scissor) gl.enable(gl.SCISSOR_TEST);
  }

  present(): void {
    this._check();
    this._gl.flush();
    this._checkError("present");
    this._onPresent?.();
  }

  createVertexBuffer(numVertices: number, data32PerVertex: number, bufferUsage = "staticDraw"): VertexBuffer3D {
    this._check();
    if (numVertices <= 0 || numVertices > 65535) throw new RangeError("numVertices deve estar entre 1 e 65535");
    if (data32PerVertex <= 0 || data32PerVertex > 64) throw new RangeError("data32PerVertex deve estar entre 1 e 64");
    return this._track(new VertexBuffer3D(this, numVertices, data32PerVertex, bufferUsage));
  }

  createIndexBuffer(numIndices: number, bufferUsage = "staticDraw"): IndexBuffer3D {
    this._check();
    if (numIndices <= 0 || numIndices > 0xfffff) throw new RangeError("numIndices inválido");
    return this._track(new IndexBuffer3D(this, numIndices, bufferUsage));
  }

  createProgram(): Program3D {
    this._check();
    return this._track(new Program3D(this));
  }

  createTexture(width: number, height: number, format: string, optimizeForRenderToTexture: boolean, streamingLevels = 0): Texture {
    this._checkTexture(width, height, format);
    void optimizeForRenderToTexture;
    void streamingLevels;
    return this._track(new Texture(this, width, height));
  }

  createCubeTexture(size: number, format: string, optimizeForRenderToTexture: boolean, streamingLevels = 0): CubeTexture {
    this._checkTexture(size, size, format);
    void optimizeForRenderToTexture;
    void streamingLevels;
    return this._track(new CubeTexture(this, size));
  }

  setProgram(program: Program3D | null): void {
    this._check();
    this._program = program;
    if (!program) {
      this._gl.useProgram(null);
      return;
    }
    if (!program._program) throw new Error("Program3D sem upload ou já descartado");
    this._gl.useProgram(program._program);
    this._programChanged(program);
  }

  /** @internal as flags do `tex` valem a partir de `setProgram`, como no Flash */
  _programChanged(program: Program3D): void {
    if (program !== this._program) return;
    this._gl.useProgram(program._program);
    for (const s of program._samplers) {
      if (!s.ignoreSampler) this._samplerStates[s.index] = { wrap: s.wrap, filter: s.filter, mipFilter: s.mipFilter };
    }
  }

  setVertexBufferAt(index: number, buffer: VertexBuffer3D | null, bufferOffset = 0, format: string = Context3DVertexBufferFormat.FLOAT_4): void {
    this._check();
    if (!Number.isInteger(index) || index < 0 || index > 7) throw new RangeError("Índice de atributo deve estar entre 0 e 7");
    const gl = this._gl;
    if (!buffer) {
      gl.disableVertexAttribArray(index);
      return;
    }
    if (!buffer._buffer) throw new Error("VertexBuffer3D já foi descartado");
    let size = 4;
    let type: number = gl.FLOAT;
    let normalized = false;
    let words = 4;
    if (format === Context3DVertexBufferFormat.BYTES_4) {
      type = gl.UNSIGNED_BYTE;
      normalized = true;
      words = 1;
    } else {
      const match = /^float([1-4])$/.exec(format);
      if (!match) throw new Error(`Formato de vértice inválido: ${format}`);
      size = words = Number(match[1]);
    }
    if (bufferOffset < 0 || bufferOffset + words > buffer._data32PerVertex) {
      throw new RangeError("bufferOffset fora do vértice");
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer._buffer);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, type, normalized, buffer._data32PerVertex * 4, bufferOffset * 4);
  }

  setProgramConstantsFromMatrix(programType: string, firstRegister: number, matrix: Matrix3D, transposedMatrix = false): void {
    const raw = matrix.rawData;
    const data = new Array<number>(16);
    for (let register = 0; register < 4; register++) {
      for (let c = 0; c < 4; c++) {
        // rawData é por colunas; transposto = cada registrador recebe uma linha (o que m44 espera)
        data[register * 4 + c] = raw[transposedMatrix ? c * 4 + register : register * 4 + c]!;
      }
    }
    this.setProgramConstantsFromVector(programType, firstRegister, data, 4);
  }

  setProgramConstantsFromVector(programType: string, firstRegister: number, data: ArrayLike<number>, numRegisters = -1): void {
    this._check();
    let target: Float32Array;
    if (programType === Context3DProgramType.VERTEX) target = this._vertexConstants;
    else if (programType === Context3DProgramType.FRAGMENT) target = this._fragmentConstants;
    else throw new Error(`Tipo de programa inválido: ${programType}`);
    const count = numRegisters < 0 ? Math.floor(data.length / 4) : numRegisters;
    if (firstRegister < 0 || (firstRegister + count) * 4 > target.length || data.length < count * 4) {
      throw new RangeError("Registradores de constante fora do intervalo");
    }
    for (let i = 0; i < count * 4; i++) target[firstRegister * 4 + i] = data[i]!;
  }

  setTextureAt(sampler: number, texture: TextureBase | null): void {
    this._check();
    this._checkSampler(sampler);
    this._textures[sampler] = texture;
  }

  setSamplerStateAt(sampler: number, wrap: string, filter: string, mipfilter: string): void {
    this._check();
    this._checkSampler(sampler);
    this._samplerStates[sampler] = { wrap, filter, mipFilter: mipfilter };
  }

  drawTriangles(indexBuffer: IndexBuffer3D, firstIndex = 0, numTriangles = -1): void {
    this._check();
    const gl = this._gl;
    const program = this._program;
    if (!program?._program) throw new Error("drawTriangles sem programa ativo");
    if (!indexBuffer._buffer) throw new Error("IndexBuffer3D já foi descartado");
    const count = numTriangles < 0 ? Math.floor((indexBuffer._numIndices - firstIndex) / 3) : numTriangles;
    if (firstIndex < 0 || count < 0 || firstIndex + count * 3 > indexBuffer._numIndices) {
      throw new RangeError("Triângulos fora do index buffer");
    }

    program._samplers.forEach((s, i) => {
      const texture = this._textures[s.index];
      if (!texture?._texture) throw new Error(`fs${s.index} é usado pelo programa mas não há textura`);
      if (texture === this._renderTexture) throw new Error("A textura alvo de render não pode ser amostrada");
      if ((texture._target === gl.TEXTURE_CUBE_MAP) !== (s.dimension === "cube")) {
        throw new Error(`fs${s.index}: tipo de textura difere do declarado no tex`);
      }
      gl.activeTexture(gl.TEXTURE0 + s.index);
      gl.bindTexture(texture._target, texture._texture);
      this._applySampler(texture, this._samplerStates[s.index]!);
      gl.uniform1i(program._samplerLocations[i]!, s.index);
    });
    if (program._vc) gl.uniform4fv(program._vc, this._vertexConstants.subarray(0, program._vcCount * 4));
    if (program._fc) gl.uniform4fv(program._fc, this._fragmentConstants.subarray(0, program._fcCount * 4));
    if (program._yflip) gl.uniform1f(program._yflip, this._renderTexture ? -1 : 1);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer._buffer);
    gl.drawElements(gl.TRIANGLES, count * 3, gl.UNSIGNED_SHORT, firstIndex * 2);
    this._checkError("drawTriangles");
  }

  setCulling(triangleFaceToCull: string): void {
    this._check();
    if (!(Object.values(Context3DTriangleFace) as string[]).includes(triangleFaceToCull)) {
      throw new Error(`Valor de culling inválido: ${triangleFaceToCull}`);
    }
    this._culling = triangleFaceToCull;
    this._applyCulling();
  }

  setDepthTest(depthMask: boolean, passCompareMode: string): void {
    this._check();
    const gl = this._gl;
    const modes: Record<string, number> = {
      [Context3DCompareMode.ALWAYS]: gl.ALWAYS,
      [Context3DCompareMode.NEVER]: gl.NEVER,
      [Context3DCompareMode.EQUAL]: gl.EQUAL,
      [Context3DCompareMode.NOT_EQUAL]: gl.NOTEQUAL,
      [Context3DCompareMode.GREATER]: gl.GREATER,
      [Context3DCompareMode.GREATER_EQUAL]: gl.GEQUAL,
      [Context3DCompareMode.LESS]: gl.LESS,
      [Context3DCompareMode.LESS_EQUAL]: gl.LEQUAL,
    };
    const mode = modes[passCompareMode];
    if (mode === undefined) throw new Error(`Modo de comparação inválido: ${passCompareMode}`);
    this._depthMask = depthMask;
    gl.depthMask(depthMask);
    gl.depthFunc(mode);
  }

  setBlendFactors(sourceFactor: string, destinationFactor: string): void {
    this._check();
    const gl = this._gl;
    const factors: Record<string, number> = {
      [Context3DBlendFactor.ONE]: gl.ONE,
      [Context3DBlendFactor.ZERO]: gl.ZERO,
      [Context3DBlendFactor.SOURCE_ALPHA]: gl.SRC_ALPHA,
      [Context3DBlendFactor.SOURCE_COLOR]: gl.SRC_COLOR,
      [Context3DBlendFactor.ONE_MINUS_SOURCE_ALPHA]: gl.ONE_MINUS_SRC_ALPHA,
      [Context3DBlendFactor.ONE_MINUS_SOURCE_COLOR]: gl.ONE_MINUS_SRC_COLOR,
      [Context3DBlendFactor.DESTINATION_ALPHA]: gl.DST_ALPHA,
      [Context3DBlendFactor.DESTINATION_COLOR]: gl.DST_COLOR,
      [Context3DBlendFactor.ONE_MINUS_DESTINATION_ALPHA]: gl.ONE_MINUS_DST_ALPHA,
      [Context3DBlendFactor.ONE_MINUS_DESTINATION_COLOR]: gl.ONE_MINUS_DST_COLOR,
    };
    const src = factors[sourceFactor];
    const dst = factors[destinationFactor];
    if (src === undefined || dst === undefined) throw new Error("Fator de blend inválido");
    if (src === gl.ONE && dst === gl.ZERO) gl.disable(gl.BLEND);
    else gl.enable(gl.BLEND);
    gl.blendFunc(src, dst);
  }

  setColorMask(red: boolean, green: boolean, blue: boolean, alpha: boolean): void {
    this._check();
    this._colorMask = [red, green, blue, alpha];
    this._gl.colorMask(red, green, blue, alpha);
  }

  /** Coordenadas em pixels do alvo, origem no canto superior esquerdo. */
  setScissorRectangle(rectangle: Rectangle | null): void {
    this._check();
    this._scissor = rectangle
      ? { x: rectangle.x, y: rectangle.y, width: rectangle.width, height: rectangle.height }
      : null;
    this._applyScissor();
  }

  setRenderToTexture(texture: TextureBase, enableDepthAndStencil = false, antiAlias = 0, surfaceSelector = 0, colorOutputIndex = 0): void {
    this._check();
    void antiAlias;
    if (!texture._texture) throw new Error("A textura já foi descartada");
    if (colorOutputIndex !== 0) throw new Error("Apenas colorOutputIndex 0 é suportado");
    const gl = this._gl;
    const faces = texture._faces();
    const face = faces[surfaceSelector];
    if (face === undefined) throw new RangeError("surfaceSelector fora do intervalo");
    const key = `${surfaceSelector}:${enableDepthAndStencil}`;
    let target = texture._framebuffers.get(key);
    if (!target) {
      const framebuffer = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, face, texture._texture, 0);
      let depth: WebGLRenderbuffer | null = null;
      if (enableDepthAndStencil) {
        depth = gl.createRenderbuffer()!;
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, texture._width, texture._height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
      }
      texture._framebuffers.set(key, (target = { framebuffer, depth }));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, texture._width, texture._height);
    this._renderTexture = texture;
    texture._mipsStale = true;
    this._applyDepthEnabled(enableDepthAndStencil);
    this._applyCulling();
    this._applyScissor();
  }

  setRenderToBackBuffer(): void {
    this._check();
    const gl = this._gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this._backBufferWidth, this._backBufferHeight);
    this._renderTexture = null;
    this._applyDepthEnabled(this._backBufferDepth);
    this._applyCulling();
    this._applyScissor();
  }

  dispose(recreate = true): void {
    if (this._disposed) return;
    for (const resource of [...this._resources]) resource.dispose();
    this._disposed = true;
    this._program = null;
    this._textures.fill(null);
    this._onDispose?.(recreate);
  }

  /** @internal */
  _release(resource: Resource): void {
    this._resources.delete(resource);
  }

  private _track<T extends Resource>(resource: T): T {
    this._resources.add(resource);
    return resource;
  }

  private _check(): void {
    if (this._disposed) throw new Error("O Context3D foi descartado");
  }

  private _checkError(where: string): void {
    if (!this.enableErrorChecking) return;
    const error = this._gl.getError();
    if (error !== this._gl.NO_ERROR) throw new Error(`Erro WebGL ${error} em ${where}`);
  }

  private _checkSampler(sampler: number): void {
    if (!Number.isInteger(sampler) || sampler < 0 || sampler > 7) throw new RangeError("Sampler deve estar entre 0 e 7");
  }

  private _checkTexture(width: number, height: number, format: string): void {
    this._check();
    for (const size of [width, height]) {
      if (!Number.isInteger(size) || size < 1 || size > MAX_TEXTURE_SIZE || (size & (size - 1)) !== 0) {
        throw new Error(`Dimensão de textura deve ser potência de dois até ${MAX_TEXTURE_SIZE}: ${size}`);
      }
    }
    if (format !== Context3DTextureFormat.BGRA) {
      throw new Error(`Formato de textura não suportado: ${format}`);
    }
  }

  private _applyDepthEnabled(enabled: boolean): void {
    if (enabled) this._gl.enable(this._gl.DEPTH_TEST);
    else this._gl.disable(this._gl.DEPTH_TEST);
  }

  /** No Flash a face da frente é a de ordem horária na tela; o alvo textura é espelhado em Y. */
  private _applyCulling(): void {
    const gl = this._gl;
    gl.frontFace(this._renderTexture ? gl.CCW : gl.CW);
    if (this._culling === Context3DTriangleFace.NONE) {
      gl.disable(gl.CULL_FACE);
      return;
    }
    gl.enable(gl.CULL_FACE);
    gl.cullFace(
      this._culling === Context3DTriangleFace.BACK
        ? gl.BACK
        : this._culling === Context3DTriangleFace.FRONT
          ? gl.FRONT
          : gl.FRONT_AND_BACK,
    );
  }

  private _applyScissor(): void {
    const gl = this._gl;
    const r = this._scissor;
    if (!r) {
      gl.disable(gl.SCISSOR_TEST);
      return;
    }
    // no alvo textura o Y já está espelhado; no back buffer a origem do GL é embaixo
    const y = this._renderTexture ? r.y : this._backBufferHeight - (r.y + r.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(r.x, y, Math.max(0, r.width), Math.max(0, r.height));
  }

  private _applySampler(texture: TextureBase, state: SamplerState): void {
    const gl = this._gl;
    const wantsMips = state.mipFilter !== Context3DMipFilter.MIPNONE;
    if (wantsMips && texture._mipsStale) {
      if (!texture._hasUserMips) gl.generateMipmap(texture._target);
      texture._mipsStale = false;
    }
    const key = `${state.wrap}|${state.filter}|${state.mipFilter}`;
    if (texture._samplerKey === key) return;
    texture._samplerKey = key;

    const nearest = state.filter === Context3DTextureFilter.NEAREST;
    let min: number = nearest ? gl.NEAREST : gl.LINEAR;
    if (state.mipFilter === Context3DMipFilter.MIPNEAREST) {
      min = nearest ? gl.NEAREST_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_NEAREST;
    } else if (state.mipFilter === Context3DMipFilter.MIPLINEAR) {
      min = nearest ? gl.NEAREST_MIPMAP_LINEAR : gl.LINEAR_MIPMAP_LINEAR;
    }
    const repeatU = state.wrap === Context3DWrapMode.REPEAT || state.wrap === Context3DWrapMode.REPEAT_U_CLAMP_V;
    const repeatV = state.wrap === Context3DWrapMode.REPEAT || state.wrap === Context3DWrapMode.CLAMP_U_REPEAT_V;
    const t = texture._target;
    gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(t, gl.TEXTURE_WRAP_S, repeatU ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(t, gl.TEXTURE_WRAP_T, repeatV ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
    if (anisotropy) {
      const level = Number(/^anisotropic(\d+)x$/.exec(state.filter)?.[1] ?? 1);
      gl.texParameterf(t, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, level);
    }
  }
}
