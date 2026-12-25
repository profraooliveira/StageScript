import type { SoundChannel } from "./SoundChannel";
import { SoundTransform } from "./SoundTransform";

let transform = new SoundTransform();

export class SoundMixer {
  /** @internal Canais tocando. */
  static readonly _channels = new Set<SoundChannel>();

  static get soundTransform(): SoundTransform {
    return new SoundTransform(transform.volume, transform.pan);
  }

  static set soundTransform(value: SoundTransform) {
    transform = new SoundTransform(value.volume, value.pan);
    for (const channel of SoundMixer._channels) channel._applyVolume();
  }

  static stopAll(): void {
    for (const channel of [...SoundMixer._channels]) channel.stop();
  }
}
