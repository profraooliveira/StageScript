/** Pedaço de uma `Geometry` que cabe em um par de buffers (índices de 16 bits). */
export interface SubGeometry {
  /** posição (3), normal (3), uv (2) por vértice */
  readonly vertexData: Float32Array;
  readonly indices: Uint16Array;
  readonly numVertices: number;
}
