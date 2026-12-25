import { EventDispatcher } from "../../events/EventDispatcher";
import type { Context3D } from "../Context3D";

/** Fonte aceita pelos uploads: um BitmapData (`_source` ou pixels RGBA). */
export interface TextureSource {
  _source?: unknown;
  width?: number;
  height?: number;
  pixels?: ArrayLike<number>;
  data?: ArrayLike<number>;
}

export class TextureBase extends EventDispatcher {
  /** @internal */
  _texture: WebGLTexture | null;
  /** @internal estado de amostragem já aplicado ao objeto GL */
  _samplerKey = "";
  /** @internal níveis de mipmap enviados pelo usuário (acima do 0) */
  _hasUserMips = false;
  /** @internal mipmaps precisam ser gerados antes da próxima amostragem com mip */
  _mipsStale = true;
  /** @internal */
  _framebuffers = new Map<string, { framebuffer: WebGLFramebuffer; depth: WebGLRenderbuffer | null }>();

  /** @internal */
  constructor(
    /** @internal */ readonly _context: Context3D,
    /** @internal */ readonly _target: number,
    /** @internal */ readonly _width: number,
    /** @internal */ readonly _height: number,
  ) {
    super();
    const gl = _context._gl;
    this._texture = gl.createTexture();
    gl.bindTexture(_target, this._texture);
    // aloca o nível 0 para a textura já ser amostrável e servir de alvo de render
    for (const face of this._faces()) {
      gl.texImage2D(face, 0, gl.RGBA, _width, _height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }

  dispose(): void {
    if (!this._texture) return;
    const gl = this._context._gl;
    for (const { framebuffer, depth } of this._framebuffers.values()) {
      gl.deleteFramebuffer(framebuffer);
      if (depth) gl.deleteRenderbuffer(depth);
    }
    this._framebuffers.clear();
    gl.deleteTexture(this._texture);
    this._texture = null;
    this._context._release(this);
  }

  /** @internal */
  _faces(): number[] {
    const gl = this._context._gl;
    if (this._target !== gl.TEXTURE_CUBE_MAP) return [this._target];
    return [0, 1, 2, 3, 4, 5].map((i) => gl.TEXTURE_CUBE_MAP_POSITIVE_X + i);
  }

  /** @internal */
  _uploadSource(face: number, level: number, source: TextureSource): void {
    const { gl, width, height } = this._begin(level);
    const image = source._source;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    // como no Flash, texturas vindas de BitmapData ficam com alfa pré-multiplicado
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const sw = source.width;
    const sh = source.height;
    if (sw !== undefined && sh !== undefined && (sw !== width || sh !== height)) {
      throw new Error(`Imagem ${sw}x${sh} não corresponde ao nível ${level} da textura (${width}x${height})`);
    }
    if (image) {
      gl.texImage2D(face, level, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image as TexImageSource);
    } else {
      const pixels = source.pixels ?? source.data;
      if (!pixels || sw === undefined || sh === undefined) throw new TypeError("Fonte de textura inválida");
      const bytes = new Uint8Array(width * height * 4);
      if (pixels.length < bytes.length) throw new RangeError("Pixels RGBA insuficientes");
      for (let i = 0; i < bytes.length; i++) bytes[i] = pixels[i]!;
      gl.texImage2D(face, level, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    }
    this._uploaded(level);
  }

  /** @internal bytes em BGRA, como o formato "bgra" do Flash */
  _uploadBytes(face: number, level: number, data: ArrayBufferLike | ArrayBufferView, offset: number): void {
    const { gl, width, height } = this._begin(level);
    const view = ArrayBuffer.isView(data) ? data : null;
    const src = new Uint8Array(
      view ? view.buffer : (data as ArrayBufferLike),
      (view ? view.byteOffset : 0) + offset,
      width * height * 4,
    );
    const rgba = new Uint8Array(src.length);
    for (let i = 0; i < src.length; i += 4) {
      rgba[i] = src[i + 2]!;
      rgba[i + 1] = src[i + 1]!;
      rgba[i + 2] = src[i]!;
      rgba[i + 3] = src[i + 3]!;
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(face, level, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    this._uploaded(level);
  }

  private _begin(level: number): { gl: WebGLRenderingContext; width: number; height: number } {
    if (!this._texture) throw new Error("A textura já foi descartada");
    if (level < 0 || level > Math.log2(Math.max(this._width, this._height))) {
      throw new RangeError("miplevel fora do intervalo");
    }
    const gl = this._context._gl;
    gl.bindTexture(this._target, this._texture);
    return { gl, width: Math.max(1, this._width >> level), height: Math.max(1, this._height >> level) };
  }

  private _uploaded(level: number): void {
    if (level > 0) this._hasUserMips = true;
    else this._mipsStale = true;
  }
}
