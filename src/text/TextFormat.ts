export class TextFormat {
  constructor(
    public font: string | null = null,
    public size: number | null = null,
    public color: number | null = null,
    public bold: boolean | null = null,
    public italic: boolean | null = null,
    public underline: boolean | null = null,
    public url: string | null = null,
    public target: string | null = null,
    public align: string | null = null,
    public leftMargin: number | null = null,
    public rightMargin: number | null = null,
    public indent: number | null = null,
    public leading: number | null = null,
  ) {}

  /** @internal Cópia com as propriedades não nulas de `other` por cima. */
  _merge(other: TextFormat | null = null): TextFormat {
    const result = Object.assign(new TextFormat(), this);
    if (other) {
      for (const [key, value] of Object.entries(other)) {
        if (value !== null && value !== undefined) (result as unknown as Record<string, unknown>)[key] = value;
      }
    }
    return result;
  }
}
