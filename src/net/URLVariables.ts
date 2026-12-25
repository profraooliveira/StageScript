/** Pares nome/valor no formato application/x-www-form-urlencoded. */
export class URLVariables {
  [name: string]: any;

  constructor(source: string | null = null) {
    if (source !== null) this.decode(source);
  }

  decode(source: string): void {
    // nome repetido na mesma leitura vira Array, como no AS3
    const params = new URLSearchParams(source);
    for (const name of new Set(params.keys())) {
      const values = params.getAll(name);
      this[name] = values.length > 1 ? values : values[0];
    }
  }

  toString(): string {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(this)) {
      for (const item of Array.isArray(value) ? value : [value]) params.append(name, String(item));
    }
    return params.toString();
  }
}
