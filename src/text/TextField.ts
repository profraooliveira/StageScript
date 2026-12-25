import { InteractiveObject } from "../display/InteractiveObject";
import { Event } from "../events/Event";
import { TextEvent } from "../events/TextEvent";
import { Point } from "../geom/Point";
import { Rectangle } from "../geom/Rectangle";
import { parseHtml, toHtml } from "./htmlText";
import { TextFormat } from "./TextFormat";

interface Run {
  text: string;
  format: TextFormat;
  width: number;
}

interface Line {
  runs: Run[];
  width: number;
  ascent: number;
  height: number;
  align: string;
  left: number;
  right: number;
}

/** Margem interna de 2px, como no Flash. */
const GUTTER = 2;

let measureContext: CanvasRenderingContext2D | null = null;

function fontOf(f: TextFormat): string {
  const family = f.font ?? "Times New Roman";
  const generic = family === "_sans" ? "sans-serif" : family === "_serif" ? "serif" : family === "_typewriter" ? "monospace" : null;
  return `${f.italic ? "italic " : ""}${f.bold ? "bold " : ""}${f.size ?? 12}px ${generic ?? `"${family}"`}`;
}

function measure(text: string, f: TextFormat): number {
  if (typeof document !== "undefined") {
    measureContext ??= document.createElement("canvas").getContext("2d");
    if (measureContext) {
      measureContext.font = fontOf(f);
      return measureContext.measureText(text).width;
    }
  }
  // Aproximação sem DOM.
  return text.length * (f.size ?? 12) * (f.bold ? 0.6 : 0.55);
}

const css = (color: number) => `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;

export class TextField extends InteractiveObject {
  private _text = "";
  private _formats: TextFormat[] = [];
  private _default = new TextFormat("Times New Roman", 12, 0x000000, false, false, false, "", "", "left", 0, 0, 0, 0);
  private _boxWidth = 100;
  private _boxHeight = 100;
  private _autoSize = "none";
  private _multiline = false;
  private _wordWrap = false;
  private _type = "dynamic";
  private _lines: Line[] | null = null;
  private _element: HTMLInputElement | HTMLTextAreaElement | null = null;

  border = false;
  borderColor = 0x000000;
  background = false;
  backgroundColor = 0xffffff;
  selectable = true;
  displayAsPassword = false;
  /** Limite e filtro valem só para digitação do usuário, como no AS3. */
  maxChars = 0;
  restrict: string | null = null;

  constructor() {
    super();
    this.addEventListener(Event.REMOVED_FROM_STAGE, () => this._removeElement());
  }

  get text(): string {
    return this._text;
  }

  set text(value: string) {
    this._text = String(value);
    this._formats = new Array<TextFormat>(this._text.length).fill(this._default);
    this._changed();
  }

  get htmlText(): string {
    return toHtml(this._text, this._formats);
  }

  set htmlText(value: string) {
    const parsed = parseHtml(String(value), this._default);
    this._text = parsed.text;
    this._formats = parsed.formats;
    this._changed();
  }

  get length(): number {
    return this._text.length;
  }

  appendText(newText: string): void {
    const added = String(newText);
    this._text += added;
    for (let i = 0; i < added.length; i++) this._formats.push(this._default);
    this._changed();
  }

  replaceText(beginIndex: number, endIndex: number, newText: string): void {
    const begin = Math.max(0, Math.min(beginIndex, this._text.length));
    const end = Math.max(begin, Math.min(endIndex, this._text.length));
    const format = this._formats[begin] ?? this._default;
    this._text = this._text.slice(0, begin) + newText + this._text.slice(end);
    this._formats.splice(begin, end - begin, ...new Array<TextFormat>(newText.length).fill(format));
    this._changed();
  }

  get defaultTextFormat(): TextFormat {
    return this._default._merge();
  }

  set defaultTextFormat(format: TextFormat) {
    this._default = this._default._merge(format);
  }

  get textColor(): number {
    return this._default.color ?? 0;
  }

  set textColor(color: number) {
    this.setTextFormat(new TextFormat(null, null, color >>> 0));
    this._default = this._default._merge(new TextFormat(null, null, color >>> 0));
  }

  setTextFormat(format: TextFormat, beginIndex = -1, endIndex = -1): void {
    const [begin, end] = this._range(beginIndex, endIndex);
    const merged = new Map<TextFormat, TextFormat>();
    for (let i = begin; i < end; i++) {
      const old = this._formats[i]!;
      let next = merged.get(old);
      if (!next) merged.set(old, (next = old._merge(format)));
      this._formats[i] = next;
    }
    this._changed();
  }

  /** Propriedades que variam no intervalo voltam como null, como no AS3. */
  getTextFormat(beginIndex = -1, endIndex = -1): TextFormat {
    if (this._text.length === 0) return this._default._merge();
    const [begin, end] = this._range(beginIndex, endIndex);
    const result = (this._formats[begin] ?? this._default)._merge() as unknown as Record<string, unknown>;
    for (let i = begin + 1; i < end; i++) {
      for (const [key, value] of Object.entries(this._formats[i]!)) {
        if (result[key] !== value) result[key] = null;
      }
    }
    return result as unknown as TextFormat;
  }

  private _range(begin: number, end: number): [number, number] {
    const length = this._text.length;
    if (begin === -1 && end === -1) return [0, length];
    if (end === -1) end = begin + 1;
    if (begin === -1) begin = 0;
    if (begin < 0 || end > length || begin > end) throw new RangeError("Índice de texto fora do intervalo.");
    return [begin, end];
  }

  get autoSize(): string {
    return this._autoSize;
  }

  set autoSize(value: string) {
    this._autoSize = value;
    this._changed();
  }

  get multiline(): boolean {
    return this._multiline;
  }

  set multiline(value: boolean) {
    this._multiline = value;
    this._removeElement();
  }

  get wordWrap(): boolean {
    return this._wordWrap;
  }

  set wordWrap(value: boolean) {
    this._wordWrap = value;
    this._changed();
  }

  get type(): string {
    return this._type;
  }

  set type(value: string) {
    this._type = value;
    if (value !== "input") this._removeElement();
  }

  /** Em um TextField, width/height mudam a caixa, não a escala. */
  override get width(): number {
    return super.width;
  }

  override set width(value: number) {
    if (!(value >= 0)) return;
    this._boxWidth = value;
    this._changed();
  }

  override get height(): number {
    return super.height;
  }

  override set height(value: number) {
    if (!(value >= 0)) return;
    this._boxHeight = value;
    this._changed();
  }

  get textWidth(): number {
    return Math.max(0, ...this._layout().map((l) => l.width));
  }

  get textHeight(): number {
    if (this._text.length === 0) return 0;
    return this._layout().reduce((sum, l) => sum + l.height, 0);
  }

  get numLines(): number {
    return this._layout().length;
  }

  private _changed(): void {
    this._lines = null;
    if (this._element && this._element.value !== this._text) this._element.value = this._text;
    if (this._autoSize === "none") return;
    this._boxHeight = this._layout().reduce((sum, l) => sum + l.height, 0) + GUTTER * 2;
    if (!this._wordWrap) {
      const width = this.textWidth + GUTTER * 2;
      const delta = this._boxWidth - width;
      if (this._autoSize === "right") this.x += delta * this.scaleX;
      else if (this._autoSize === "center") this.x += (delta / 2) * this.scaleX;
      this._boxWidth = width;
    }
  }

  private _layout(): Line[] {
    if (this._lines) return this._lines;
    const lines: Line[] = [];
    let line!: Line;
    const newLine = (format: TextFormat) => {
      const size = format.size ?? 12;
      line = {
        runs: [],
        width: 0,
        ascent: size * 0.9,
        height: size * 1.15 + (format.leading ?? 0),
        align: format.align ?? "left",
        left: (format.leftMargin ?? 0) + (format.indent ?? 0),
        right: format.rightMargin ?? 0,
      };
      lines.push(line);
    };
    const add = (text: string, format: TextFormat) => {
      const size = format.size ?? 12;
      line.ascent = Math.max(line.ascent, size * 0.9);
      line.height = Math.max(line.height, size * 1.15 + (format.leading ?? 0));
      const last = line.runs[line.runs.length - 1];
      if (last && last.format === format) {
        line.width -= last.width;
        last.text += text;
        last.width = measure(last.text, format);
        line.width += last.width;
      } else {
        const run = { text, format, width: measure(text, format) };
        line.runs.push(run);
        line.width += run.width;
      }
    };

    newLine(this._formats[0] ?? this._default);
    const available = () => this._boxWidth - GUTTER * 2 - line.left - line.right;
    // Segmenta em quebras, espaços e palavras, sempre com um único formato.
    let i = 0;
    while (i < this._text.length) {
      const format = this._formats[i]!;
      const char = this._text[i]!;
      if (char === "\n" || char === "\r") {
        i += char === "\r" && this._text[i + 1] === "\n" ? 2 : 1;
        newLine(this._formats[i] ?? format);
        continue;
      }
      const space = char === " " || char === "\t";
      let j = i + 1;
      while (j < this._text.length && this._formats[j] === format) {
        const c = this._text[j]!;
        if (c === "\n" || c === "\r" || (c === " " || c === "\t") !== space) break;
        j++;
      }
      const piece = this._text.slice(i, j);
      i = j;
      if (this._wordWrap && !space && line.width + measure(piece, format) > available()) {
        if (line.width > 0) newLine(format);
        if (measure(piece, format) > available()) {
          for (const c of piece) {
            if (line.width > 0 && line.width + measure(c, format) > available()) newLine(format);
            add(c, format);
          }
          continue;
        }
      }
      add(piece, format);
    }
    this._lines = lines;
    return lines;
  }

  override _renderSelf(ctx: CanvasRenderingContext2D): void {
    const w = this._boxWidth;
    const h = this._boxHeight;
    if (this.background) {
      ctx.fillStyle = css(this.backgroundColor);
      ctx.fillRect(0, 0, w, h);
    }
    if (this.border) {
      ctx.strokeStyle = css(this.borderColor);
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, w, h);
    }
    if (this._element) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    let y = GUTTER;
    for (const line of this._layout()) {
      const free = w - GUTTER * 2 - line.left - line.right - line.width;
      let x = GUTTER + line.left + (line.align === "center" ? free / 2 : line.align === "right" ? free : 0);
      for (const run of line.runs) {
        const text = this.displayAsPassword ? "*".repeat(run.text.length) : run.text;
        ctx.font = fontOf(run.format);
        ctx.fillStyle = css(run.format.color ?? 0);
        ctx.fillText(text, x, y + line.ascent);
        if (run.format.underline) ctx.fillRect(x, y + line.ascent + 1, run.width, 1);
        x += run.width;
      }
      y += line.height;
    }
    ctx.restore();
  }

  override _getSelfBounds(): Rectangle {
    return new Rectangle(0, 0, this._boxWidth, this._boxHeight);
  }

  override _hitTestSelf(localX: number, localY: number): boolean {
    return localX >= 0 && localY >= 0 && localX <= this._boxWidth && localY <= this._boxHeight;
  }

  override _cursor(): string | null {
    return this.selectable || this._type === "input" ? "text" : null;
  }

  override _advanceFrame(): void {
    super._advanceFrame();
    if (this._type === "input") this._syncElement();
  }

  /** @internal Aplica o que o usuário digitou, respeitando restrict e maxChars. */
  _userInput(value: string): void {
    let next = this.restrict === null ? value : [...value].filter(allowed(this.restrict)).join("");
    if (this.maxChars > 0) next = next.slice(0, this.maxChars);
    if (this._element && this._element.value !== next) this._element.value = next;
    if (next === this._text) return;
    const inserted = next.length > this._text.length ? next.slice(this._text.length) : "";
    this.text = next;
    if (inserted) this.dispatchEvent(new TextEvent(TextEvent.TEXT_INPUT, true, true, inserted));
    this.dispatchEvent(new Event(Event.CHANGE, true));
  }

  private _syncElement(): void {
    const stage = this._stage;
    const canvas = stage?._canvas;
    if (typeof document === "undefined" || !stage || !canvas?.parentElement) return;
    let element = this._element;
    if (!element) {
      element = document.createElement(this._multiline ? "textarea" : "input");
      element.value = this._text;
      Object.assign(element.style, {
        position: "absolute",
        border: "none",
        outline: "none",
        padding: `${GUTTER}px`,
        margin: "0",
        background: "transparent",
        boxSizing: "border-box",
        resize: "none",
        transformOrigin: "0 0",
      });
      if (element instanceof HTMLInputElement) element.type = this.displayAsPassword ? "password" : "text";
      const input = element;
      input.addEventListener("input", () => this._userInput(input.value));
      input.addEventListener("focus", () => {
        if (this._stage) this._stage.focus = this;
      });
      canvas.parentElement.appendChild(element);
      this._element = element;
    }
    let visible = true;
    for (let node: { visible: boolean; parent: unknown } | null = this; node; node = node.parent as typeof node) {
      if (!node.visible) visible = false;
    }
    const origin = this.localToGlobal(new Point(0, 0));
    const right = this.localToGlobal(new Point(1, 0));
    const down = this.localToGlobal(new Point(0, 1));
    const sx = canvas.clientWidth / stage.stageWidth || 1;
    const sy = canvas.clientHeight / stage.stageHeight || 1;
    const f = this._default;
    Object.assign(element.style, {
      display: visible ? "block" : "none",
      left: `${canvas.offsetLeft + origin.x * sx}px`,
      top: `${canvas.offsetTop + origin.y * sy}px`,
      width: `${this._boxWidth}px`,
      height: `${this._boxHeight}px`,
      transform: `matrix(${(right.x - origin.x) * sx}, ${(right.y - origin.y) * sy}, ${(down.x - origin.x) * sx}, ${(down.y - origin.y) * sy}, 0, 0)`,
      font: fontOf(f),
      color: css(f.color ?? 0),
      textAlign: f.align ?? "left",
    });
  }

  private _removeElement(): void {
    this._element?.remove();
    this._element = null;
  }
}

/** Filtro no formato do `restrict` do AS3: intervalos, `^` para excluir, `\` para escapar. */
function allowed(restrict: string): (c: string) => boolean {
  const rules: { from: string; to: string; include: boolean }[] = [];
  let include = true;
  let i = 0;
  const next = () => (restrict[i] === "\\" ? restrict[++i]! : restrict[i]!);
  if (restrict[0] === "^") rules.push({ from: "\0", to: "\uffff", include: true });
  for (; i < restrict.length; i++) {
    if (restrict[i] === "^") {
      include = !include;
      continue;
    }
    const from = next();
    let to = from;
    if (restrict[i + 1] === "-" && i + 2 < restrict.length) {
      i += 2;
      to = next();
    }
    rules.push({ from, to, include });
  }
  return (c) => rules.reduce((ok, r) => (c >= r.from && c <= r.to ? r.include : ok), false);
}
