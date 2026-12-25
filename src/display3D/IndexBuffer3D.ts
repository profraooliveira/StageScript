import type { Context3D } from "./Context3D";

export class IndexBuffer3D {
  /** @internal */
  _buffer: WebGLBuffer | null;

  /** @internal Use `Context3D.createIndexBuffer`. */
  constructor(
    /** @internal */ readonly _context: Context3D,
    /** @internal */ readonly _numIndices: number,
    bufferUsage: string,
  ) {
    const gl = _context._gl;
    this._buffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, _numIndices * 2, bufferUsage === "dynamicDraw" ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  }

  uploadFromVector(data: ArrayLike<number>, startOffset: number, count: number): void {
    this._checkRange(startOffset, count);
    if (data.length < count) throw new RangeError("Dados insuficientes para os índices pedidos");
    const indices = new Uint16Array(count);
    for (let i = 0; i < count; i++) indices[i] = data[i]!;
    this._upload(indices, startOffset);
  }

  /** `data`: ArrayBuffer ou typed array com índices de 16 bits little-endian. */
  uploadFromByteArray(data: ArrayBufferLike | ArrayBufferView, byteArrayOffset: number, startOffset: number, count: number): void {
    this._checkRange(startOffset, count);
    const view = ArrayBuffer.isView(data) ? data : null;
    const bytes = new Uint8Array(
      view ? view.buffer : (data as ArrayBufferLike),
      (view ? view.byteOffset : 0) + byteArrayOffset,
      count * 2,
    );
    this._upload(bytes, startOffset);
  }

  dispose(): void {
    if (!this._buffer) return;
    this._context._gl.deleteBuffer(this._buffer);
    this._buffer = null;
    this._context._release(this);
  }

  private _checkRange(start: number, count: number): void {
    if (!this._buffer) throw new Error("IndexBuffer3D já foi descartado");
    if (start < 0 || count < 0 || start + count > this._numIndices) {
      throw new RangeError("Intervalo de índices fora do buffer");
    }
  }

  private _upload(data: ArrayBufferView, startOffset: number): void {
    const gl = this._context._gl;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._buffer);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, startOffset * 2, data as ArrayBufferView<ArrayBuffer>);
  }
}
