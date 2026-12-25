import { TextFormat } from "./TextFormat";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[code.toLowerCase()] ?? all;
  });
}

function encode(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** @internal Subconjunto de HTML do TextField: p, br, b, i, u, a, font. */
export function parseHtml(html: string, base: TextFormat): { text: string; formats: TextFormat[] } {
  let text = "";
  const formats: TextFormat[] = [];
  const stack: { tag: string; format: TextFormat }[] = [];
  const current = () => stack[stack.length - 1]?.format ?? base;
  const push = (s: string, format: TextFormat) => {
    text += s;
    for (let i = 0; i < s.length; i++) formats.push(format);
  };
  let paragraphBreak = false;
  for (const token of html.match(/<[^>]*>|[^<]+|</g) ?? []) {
    const tag = /^<\s*(\/?)\s*([a-z]+)([^>]*?)\/?\s*>$/i.exec(token);
    if (!tag) {
      if (paragraphBreak) {
        push("\n", current());
        paragraphBreak = false;
      }
      push(decode(token), current());
      continue;
    }
    const [, closing, rawName = "", attrText = ""] = tag;
    const name = rawName.toLowerCase();
    if (name === "br") {
      push("\n", current());
    } else if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]!.tag === name) {
          stack.length = i;
          break;
        }
      }
      if (name === "p") paragraphBreak = true;
    } else {
      const attrs: Record<string, string> = {};
      for (const m of attrText.matchAll(/([a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/gi)) {
        attrs[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
      }
      const format = current()._merge();
      if (name === "b") format.bold = true;
      else if (name === "i") format.italic = true;
      else if (name === "u") format.underline = true;
      else if (name === "a") {
        format.url = attrs.href ?? null;
        format.target = attrs.target ?? null;
      } else if (name === "p") {
        if (paragraphBreak) {
          push("\n", current());
          paragraphBreak = false;
        }
        if (attrs.align) format.align = attrs.align.toLowerCase();
      } else if (name === "font") {
        if (attrs.face) format.font = attrs.face;
        if (attrs.size) format.size = /^[+-]/.test(attrs.size) ? (format.size ?? 12) + Number(attrs.size) : Number(attrs.size);
        if (attrs.color) format.color = parseInt(attrs.color.replace("#", ""), 16);
      }
      stack.push({ tag: name, format });
    }
  }
  return { text, formats };
}

/** @internal */
export function toHtml(text: string, formats: TextFormat[]): string {
  let out = "";
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i < text.length && formats[i] === formats[start]) continue;
    const f = formats[start]!;
    let run = encode(text.slice(start, i)).replace(/\r\n|\r|\n/g, "<br>");
    if (f.underline) run = `<u>${run}</u>`;
    if (f.italic) run = `<i>${run}</i>`;
    if (f.bold) run = `<b>${run}</b>`;
    if (f.url) run = `<a href="${encode(f.url)}">${run}</a>`;
    const color = (f.color ?? 0).toString(16).padStart(6, "0").toUpperCase();
    out += `<font face="${encode(f.font ?? "")}" size="${f.size}" color="#${color}">${run}</font>`;
    start = i;
  }
  return out;
}
