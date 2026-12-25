import { Rectangle } from "../geom/Rectangle";
import { Bitmap } from "./Bitmap";
import { BitmapData } from "./BitmapData";
import { MovieClip, type BitmapRegion, type TimelineDef } from "./MovieClip";

export interface SpriteSheetOptions {
  frameWidth: number;
  frameHeight: number;
  /** Total de quadros; padrão: quantos couberem na imagem. */
  count?: number;
}

export interface SpriteSheet {
  bitmapData: BitmapData;
  frames: BitmapRegion[];
}

export type SymbolClass = new () => object;

const symbols = new Map<string, TimelineDef>();
const links = new Map<string, SymbolClass>();
const attached = new WeakSet<object>();

/** Biblioteca de símbolos do Flash, com "Linkage → Class". */
export class Library {
  static define(name: string, definition: TimelineDef | (Omit<TimelineDef, "frames"> & { frames?: never })): void {
    symbols.set(name, { ...definition, frames: definition.frames ?? [] });
  }

  static has(name: string): boolean {
    return symbols.has(name);
  }

  static get(name: string): TimelineDef | null {
    return symbols.get(name) ?? null;
  }

  static link(name: string, cls: SymbolClass): void {
    links.set(name, cls);
  }

  /** Instancia a classe vinculada ao símbolo (MovieClip se não houver vínculo). */
  static create<T = MovieClip>(name: string): T {
    const cls = links.get(name) ?? MovieClip;
    const instance = new cls();
    if (!attached.has(instance)) Library.attach(instance, name);
    return instance as T;
  }

  /**
   * Aplica o símbolo ao objeto: MovieClip recebe a linha do tempo; Bitmap, o bitmap do
   * quadro 1; Sprite, o conteúdo do quadro 1.
   */
  static attach(target: object, name: string): void {
    const def = symbols.get(name);
    if (!def) throw new ReferenceError(`Símbolo "${name}" não definido na Library.`);
    attached.add(target);
    const media = def.source !== undefined || def.video !== undefined || def.gif !== undefined || def.lottie !== undefined;
    if (media && !(target instanceof MovieClip)) throw new TypeError(`Símbolo "${name}" é de mídia: só se aplica a MovieClip.`);
    if (target instanceof MovieClip) {
      target._setTimeline(def);
      return;
    }
    const first = def.frames[0] ?? null;
    if (target instanceof Bitmap) {
      if (first instanceof BitmapData) target.bitmapData = first;
      else if (first && typeof first === "object" && "bitmapData" in first) {
        target.bitmapData = first.bitmapData;
        target._sourceRect = first.rect;
      }
      return;
    }
    const holder = target as { addChild?: (child: object) => unknown };
    if (typeof holder.addChild !== "function") {
      throw new TypeError(`Símbolo "${name}" não pode ser aplicado a este objeto.`);
    }
    const clip = new MovieClip();
    clip._setTimeline({ frames: [first] });
    while (clip.numChildren > 0) holder.addChild(clip.getChildAt(0));
  }

  /** Remove todos os símbolos e vínculos. */
  static clear(): void {
    symbols.clear();
    links.clear();
  }

  static sliceSheet(bitmapData: BitmapData, options: SpriteSheetOptions): SpriteSheet {
    const { frameWidth, frameHeight } = options;
    if (!(frameWidth > 0 && frameHeight > 0)) throw new RangeError("Tamanho de quadro inválido.");
    const columns = Math.floor(bitmapData.width / frameWidth);
    const max = columns * Math.floor(bitmapData.height / frameHeight);
    const count = Math.min(options.count ?? max, max);
    const frames: BitmapRegion[] = [];
    for (let i = 0; i < count; i++) {
      const x = (i % columns) * frameWidth;
      const y = Math.floor(i / columns) * frameHeight;
      frames.push({ bitmapData, rect: new Rectangle(x, y, frameWidth, frameHeight) });
    }
    return { bitmapData, frames };
  }

  static loadSpriteSheet(url: string, options: SpriteSheetOptions): Promise<SpriteSheet> {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error(`Não foi possível carregar a spritesheet: ${url}`));
      if (typeof Image === "undefined") return fail();
      const image = new Image();
      image.onerror = fail;
      image.onload = () => resolve(Library.sliceSheet(BitmapData._fromImage(image), options));
      image.src = url;
    });
  }

  /** `frames` escolhe índices (base 0) da spritesheet; padrão: todos, em ordem. */
  static defineFromSheet(
    name: string,
    sheet: SpriteSheet,
    options: { frames?: number[]; labels?: Record<string, number>; frameRate?: number } = {},
  ): void {
    const frames = options.frames
      ? options.frames.map((i) => {
          const frame = sheet.frames[i];
          if (!frame) throw new RangeError(`Quadro ${i} fora da spritesheet.`);
          return frame;
        })
      : sheet.frames.slice();
    Library.define(name, { frames, labels: options.labels, frameRate: options.frameRate });
  }
}
