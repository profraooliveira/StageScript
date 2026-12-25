import { HtmlMedia } from "./HtmlMedia";
import { defaultTags } from "./registry";

export class HtmlVideo extends HtmlMedia {
  private get _video(): HTMLVideoElement { return this.element as HTMLVideoElement; }
  get videoWidth(): number { return this._video.videoWidth; }
  get videoHeight(): number { return this._video.videoHeight; }
  get poster(): string { return this._video.getAttribute("poster") ?? ""; }
  set poster(value: string) { this._video.setAttribute("poster", value); }
}

defaultTags.set(HtmlVideo, "video");
