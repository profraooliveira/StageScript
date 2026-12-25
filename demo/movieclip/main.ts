import { Event, Html, IOErrorEvent, MovieClip, Stage, type HtmlMovieClip, type ITimeline } from "../../src";

type Loadable = ITimeline & { addEventListener(type: string, listener: (e: any) => void): void };

const canvasClip = (id: string, clip: MovieClip): MovieClip => {
  const stage = new Stage(document.querySelector<HTMLCanvasElement>(`#${id}`)!, { width: 160, height: 120, frameRate: 30 });
  stage.addChild(clip);
  stage._start();
  return clip;
};

const gif = MovieClip.fromGif("anim.gif");
gif.x = gif.y = 20;
const clips: Record<string, ITimeline> = {
  gif: canvasClip("gif", gif),
  video: canvasClip("video", MovieClip.fromVideo("anim.webm", { muted: true })),
  lottie: canvasClip("lottie", MovieClip.fromLottie("anim.json")),
};
const main = ["gif", "video", "lottie", "html"];
const loaded: string[] = [];
const failed: string[] = [];
const watch = (id: string, clip: Loadable): void => {
  clip.addEventListener(Event.COMPLETE, () => loaded.push(id));
  clip.addEventListener(IOErrorEvent.IO_ERROR, (e: IOErrorEvent) => {
    failed.push(id);
    console.error(id, e.text);
  });
};
for (const [id, clip] of Object.entries(clips)) watch(id, clip as Loadable);
for (const id of ["html", "hgif", "hvideo", "hlottie", "hcss"]) {
  const clip = Html.get<HtmlMovieClip>(`#${id}`)!;
  clips[id] = clip;
  watch(id, clip);
}

document.querySelector("#play")!.addEventListener("click", () => main.forEach((id) => clips[id]!.play()));
document.querySelector("#stop")!.addEventListener("click", () => main.forEach((id) => clips[id]!.stop()));
document.querySelector("#goto")!.addEventListener("click", () => main.forEach((id) => clips[id]!.gotoAndStop(3)));

const report = (): void => {
  for (const [id, clip] of Object.entries(clips)) {
    const caption = document.querySelector(`#${id}`)!.closest("figure")!.querySelector("figcaption")!;
    caption.textContent = `${id}: ${clip.currentFrame}/${clip.totalFrames} ${clip.currentTime.toFixed(2)}s ${clip.isPlaying ? "▶" : "■"}`;
  }
  requestAnimationFrame(report);
};
report();

(window as unknown as Record<string, unknown>).demo = { clips, loaded, failed };
