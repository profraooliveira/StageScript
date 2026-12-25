import { HtmlMedia } from "./HtmlMedia";
import { defaultTags } from "./registry";

export class HtmlAudio extends HtmlMedia {}

defaultTags.set(HtmlAudio, "audio");
