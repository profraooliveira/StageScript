import type { Context3D } from "./Context3D";

export class VertexBuffer3D {
  /** @internal */
  _buffer: WebGLBuffer | null;

  /** @internal Use `Context3D.createVertexBuffer`. */
  constructor(
    /** @internal */ readonly _context: Context3D,
    /** @internal */ readonly _numVertices: number,
    /** @internal */ readonly _data32PerVertex: number,
    bufferUsage: string,
  ) {
    const gl = _context._gl;
    this._buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      _numVertices * _data32PerVertex * 4,
      bufferUsage === "dynamicDraw" ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW,
    );
  }

  uploadFromVector(data: ArrayLike<number>, startVertex: number, numVertices: number): void {
    const n = numVertices * this._data32PerVertex;
    this._checkRange(startVertex, numVertices);
    if (data.length < n) throw new RangeError("Dados insuficientes para os vértices pedidos");
    const floats = new Float32Array(n);
    for (let i = 0; i < n; i++) floats[i] = data[i]!;
    this._upload(floats, startVertex);
  }

  /** `data`: ArrayBuffer ou typed array em little-endian (no lugar do ByteArray). */
  uploadFromByteArray(data: ArrayBufferLike | ArrayBufferView, byteArrayOffset: number, startVertex: number, numVertices: number): void {
    this._checkRange(startVertex, numVertices);
    const view = ArrayBuffer.isView(data) ? data : null;
    const bytes = new Uint8Array(
      view ? view.buffer : (data as ArrayBufferLike),
      (view ? view.byteOffset : 0) + byteArrayOffset,
      numVertices * this._data32PerVertex * 4,
    );
    this._upload(bytes, startVertex);
  }

  dispose(): void {
    if (!this._buffer) return;
    this._context._gl.deleteBuffer(this._buffer);
    this._buffer = null;
    this._context._release(this);
  }

  private _checkRange(start: number, count: number): void {
    if (!this._buffer) throw new Error("VertexBuffer3D já foi descartado");
    if (start < 0 || count < 0 || start + count > this._numVertices) {
      throw new RangeError("Intervalo de vértices fora do buffer");
    }
  }

  private _upload(data: ArrayBufferView, startVertex: number): void {
    const gl = this._context._gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this._buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, startVertex * this._data32PerVertex * 4, data as ArrayBufferView<ArrayBuffer>);
  }
}
