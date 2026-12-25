import {
  AGALMiniAssembler, Context3DProgramType, Context3DVertexBufferFormat, Event, Matrix3D, MouseEvent, MovieClip,
  Library, Sprite, TextField, TextFieldAutoSize, TextFormat, run, type Context3D,
} from "../../src";

const COLORS = [0xff8800, 0x00c2ff, 0x7cfc00];

Library.define("Blink", {
  frames: [
    (g) => { g.beginFill(0xe63946); g.drawCircle(0, 0, 45); g.endFill(); },
    (g) => { g.beginFill(0xf1c40f); g.drawRect(-42, -42, 84, 84); g.endFill(); },
    (g) => { g.beginFill(0x2ecc71); g.moveTo(0, -50); g.lineTo(48, 40); g.lineTo(-48, 40); g.endFill(); },
  ],
});

class Blink extends MovieClip {
  constructor() {
    super();
    Library.attach(this, "Blink");
    this.addEventListener(Event.ENTER_FRAME, this.onFrame);
  }
  private ticks = 0;
  private onFrame = (): void => {
    // a linha do tempo roda na velocidade do palco: segura cada quadro por meio segundo
    this.gotoAndStop(1 + (Math.floor(this.ticks++ / 30) % this.totalFrames));
  };
}

class Main extends Sprite {
  private readonly spinner = new Sprite();
  private color = 0;
  private context: Context3D | null = null;
  private draw3D: (() => void) | null = null;

  constructor() {
    super();
    const title = new TextField();
    title.defaultTextFormat = new TextFormat("Arial", 28, 0xffffff, true);
    title.autoSize = TextFieldAutoSize.LEFT;
    title.selectable = false;
    title.text = "StageScript: 2D sobre Stage3D (clique no quadrado)";
    title.x = 30;
    title.y = 24;
    this.addChild(title);

    this.paint();
    this.spinner.x = 180;
    this.spinner.y = 200;
    this.spinner.buttonMode = true;
    this.spinner.addEventListener(MouseEvent.CLICK, () => {
      this.color = (this.color + 1) % COLORS.length;
      this.paint();
    });
    this.spinner.addEventListener(Event.ENTER_FRAME, () => (this.spinner.rotation += 2));
    this.addChild(this.spinner);

    const blink = new Blink();
    blink.x = 640;
    blink.y = 200;
    this.addChild(blink);

    const stage3D = this.stage!.stage3Ds[0]!;
    stage3D.addEventListener(Event.CONTEXT3D_CREATE, () => this.setup3D(stage3D.context3D!));
    stage3D.requestContext3D();
    this.addEventListener(Event.ENTER_FRAME, () => this.draw3D?.());
  }

  private paint(): void {
    const g = this.spinner.graphics;
    g.clear();
    g.beginFill(COLORS[this.color]!);
    g.drawRect(-60, -60, 120, 120);
    g.endFill();
  }

  private setup3D(context: Context3D): void {
    this.context = context;
    context.configureBackBuffer(800, 600, 2);

    const vertices = context.createVertexBuffer(3, 6);
    // x, y, z, r, g, b
    vertices.uploadFromVector([
      -0.7, -0.8, 0, 1, 0, 0,
      0, 0.45, 0, 0, 1, 0,
      0.7, -0.8, 0, 0, 0, 1,
    ], 0, 3);
    const indices = context.createIndexBuffer(3);
    indices.uploadFromVector([0, 1, 2], 0, 3);

    const program = context.createProgram();
    program.upload(
      AGALMiniAssembler.assemble(Context3DProgramType.VERTEX, "m44 op, va0, vc0\nmov v0, va1"),
      AGALMiniAssembler.assemble(Context3DProgramType.FRAGMENT, "mov oc, v0"),
    );

    const matrix = new Matrix3D();
    this.draw3D = () => {
      const c = this.context!;
      c.clear(0.08, 0.09, 0.16, 1);
      c.setProgram(program);
      c.setVertexBufferAt(0, vertices, 0, Context3DVertexBufferFormat.FLOAT_3);
      c.setVertexBufferAt(1, vertices, 3, Context3DVertexBufferFormat.FLOAT_3);
      c.setProgramConstantsFromMatrix(Context3DProgramType.VERTEX, 0, matrix, true);
      c.drawTriangles(indices);
      c.present();
    };
  }
}

const app = run(Main, "#stage", { frameRate: 60, backgroundColor: 0x222222 });
(window as unknown as { app: typeof app }).app = app;
