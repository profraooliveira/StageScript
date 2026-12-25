/** API pública do runtime StageScript. */

// events
export { ErrorEvent } from "./events/ErrorEvent";
export { Event } from "./events/Event";
export { EventDispatcher } from "./events/EventDispatcher";
export { EventPhase } from "./events/EventPhase";
export { FocusEvent } from "./events/FocusEvent";
export { IEventDispatcher } from "./utils/interfaces";
export { IOErrorEvent } from "./events/IOErrorEvent";
export { KeyboardEvent } from "./events/KeyboardEvent";
export { MouseEvent } from "./events/MouseEvent";
export { ProgressEvent } from "./events/ProgressEvent";
export { TextEvent } from "./events/TextEvent";
export { TimerEvent } from "./events/TimerEvent";

// geom
export { ColorTransform } from "./geom/ColorTransform";
export { Matrix } from "./geom/Matrix";
export { Matrix3D } from "./geom/Matrix3D";
export { Orientation3D } from "./geom/Orientation3D";
export { PerspectiveProjection } from "./geom/PerspectiveProjection";
export { Point } from "./geom/Point";
export { Rectangle } from "./geom/Rectangle";
export { Transform } from "./geom/Transform";
export { Utils3D } from "./geom/Utils3D";
export { Vector3D } from "./geom/Vector3D";

// utils
export { Timer } from "./utils/Timer";
export { getDefinitionByName } from "./utils/getDefinitionByName";
export { getQualifiedClassName } from "./utils/getQualifiedClassName";
export { getTimer } from "./utils/getTimer";
export { registerClass } from "./utils/registerClass";

export { getQualifiedSuperclassName } from "./utils/getQualifiedSuperclassName";
export { clearInterval, clearTimeout, setInterval, setTimeout } from "./utils/timers";

// errors
export { ArgumentError } from "./errors/ArgumentError";
export { DefinitionError } from "./errors/DefinitionError";
export { EOFError } from "./errors/EOFError";
export { IllegalOperationError } from "./errors/IllegalOperationError";
export { IOError } from "./errors/IOError";
export { SecurityError } from "./errors/SecurityError";
export { VerifyError } from "./errors/VerifyError";

// helpers do código gerado a partir de `.sts` (inclui Dictionary, trace, int, uint)
export * from "./compiler/helpers";

// ui
export { Keyboard } from "./ui/Keyboard";
export { Mouse } from "./ui/Mouse";
export { MouseCursor } from "./ui/MouseCursor";

// display
export { Bitmap } from "./display/Bitmap";
export { BitmapData } from "./display/BitmapData";
export { BlendMode } from "./display/BlendMode";
export { CapsStyle } from "./display/CapsStyle";
export { DisplayObject } from "./display/DisplayObject";
export { DisplayObjectContainer } from "./display/DisplayObjectContainer";
export { FrameLabel } from "./display/FrameLabel";
export { GradientType } from "./display/GradientType";
export { Graphics } from "./display/Graphics";
export { InteractiveObject } from "./display/InteractiveObject";
export { JointStyle } from "./display/JointStyle";
export { Library } from "./display/Library";
export type { SpriteSheet, SpriteSheetOptions, SymbolClass } from "./display/Library";
export { LineScaleMode } from "./display/LineScaleMode";
export { Loader } from "./display/Loader";
export { LoaderInfo } from "./display/LoaderInfo";
export { MovieClip } from "./display/MovieClip";
export type { FrameChild, FrameChildSpec, FrameDef, TimelineDef, BitmapRegion } from "./display/MovieClip";
export type { VideoClipOptions, GifClipOptions, LottieClipOptions } from "./display/MovieClip";
export type { FrameSource, NativePlayback } from "./display/timeline/FrameSource";
export { GifSource } from "./display/timeline/GifSource";
export type { ITimeline, LabelPosition } from "./display/timeline/ITimeline";
export { LottieSource } from "./display/timeline/LottieSource";
export { VideoSource } from "./display/timeline/VideoSource";
export { HtmlMovieClip } from "./html/HtmlMovieClip";
export { PixelSnapping } from "./display/PixelSnapping";
export { Scene } from "./display/Scene";
export { Shape } from "./display/Shape";
export { SimpleButton } from "./display/SimpleButton";
export { SpreadMethod } from "./display/SpreadMethod";
export { Sprite } from "./display/Sprite";
export { Stage } from "./display/Stage";
export type { StageOptions, InjectMouseExtra, InjectKeyExtra } from "./display/Stage";
export { Stage3D } from "./display/Stage3D";
export { StageAlign } from "./display/StageAlign";
export { StageDisplayState } from "./display/StageDisplayState";
export { StageQuality } from "./display/StageQuality";
export { StageScaleMode } from "./display/StageScaleMode";

// display3D
export { Context3D } from "./display3D/Context3D";
export { Context3DBlendFactor } from "./display3D/Context3DBlendFactor";
export { Context3DClearMask } from "./display3D/Context3DClearMask";
export { Context3DCompareMode } from "./display3D/Context3DCompareMode";
export { Context3DMipFilter } from "./display3D/Context3DMipFilter";
export { Context3DProfile } from "./display3D/Context3DProfile";
export { Context3DProgramType } from "./display3D/Context3DProgramType";
export { Context3DRenderMode } from "./display3D/Context3DRenderMode";
export { Context3DTextureFilter } from "./display3D/Context3DTextureFilter";
export { Context3DTextureFormat } from "./display3D/Context3DTextureFormat";
export { Context3DTriangleFace } from "./display3D/Context3DTriangleFace";
export { Context3DVertexBufferFormat } from "./display3D/Context3DVertexBufferFormat";
export { Context3DWrapMode } from "./display3D/Context3DWrapMode";
export { IndexBuffer3D } from "./display3D/IndexBuffer3D";
export { Program3D } from "./display3D/Program3D";
export { VertexBuffer3D } from "./display3D/VertexBuffer3D";

// display3D/textures
export { CubeTexture } from "./display3D/textures/CubeTexture";
export { Texture } from "./display3D/textures/Texture";
export { TextureBase } from "./display3D/textures/TextureBase";
export type { TextureSource } from "./display3D/textures/TextureBase";

// utils3D
export { AGALMiniAssembler } from "./utils3D/AGALMiniAssembler";
export type { AGALProgram, AGALSampler } from "./utils3D/AGALMiniAssembler";
export { PerspectiveMatrix3D } from "./utils3D/PerspectiveMatrix3D";

// text
export { TextField } from "./text/TextField";
export { TextFieldAutoSize } from "./text/TextFieldAutoSize";
export { TextFieldType } from "./text/TextFieldType";
export { TextFormat } from "./text/TextFormat";
export { TextFormatAlign } from "./text/TextFormatAlign";

// media
export { Sound } from "./media/Sound";
export { SoundChannel } from "./media/SoundChannel";
export { SoundMixer } from "./media/SoundMixer";
export { SoundTransform } from "./media/SoundTransform";

// net
export { Json } from "./net/Json";
export type { JsonBody, JsonClass, JsonField, JsonFieldType, JsonOptions } from "./net/Json";
export { JsonError } from "./net/JsonError";
export { SharedObject } from "./net/SharedObject";
export { SharedObjectFlushStatus } from "./net/SharedObjectFlushStatus";
export { URLLoader } from "./net/URLLoader";
export { URLLoaderDataFormat } from "./net/URLLoaderDataFormat";
export { URLRequest } from "./net/URLRequest";
export { URLRequestMethod } from "./net/URLRequestMethod";
export { HttpClient } from "./net/HttpClient";
export type { HttpClientOptions, HttpOptions, HttpTransport } from "./net/HttpClient";
export { HttpError } from "./net/HttpError";
export { HttpRequest } from "./net/HttpRequest";
export { HttpResponse } from "./net/HttpResponse";
export { NetError } from "./net/NetError";
export { URLVariables } from "./net/URLVariables";
export { navigateToURL } from "./net/navigateToURL";
export { IRealtimeClient } from "./net/IRealtimeClient";
export type { RequestOptions } from "./net/IRealtimeClient";
export { RealtimeError } from "./net/RealtimeError";
export { RealtimeEvent } from "./net/RealtimeEvent";
export { RealtimeState } from "./net/RealtimeState";
export type { PendingCall, RealtimeOptions, ReconnectOptions } from "./net/RealtimeClient";
export { WebSocketClient } from "./net/WebSocketClient";
export type { Envelope, WebSocketCodec, WebSocketOptions } from "./net/WebSocketClient";

// html
export { Html } from "./html/Html";
export { HtmlAudio } from "./html/HtmlAudio";
export { HtmlButton } from "./html/HtmlButton";
export { HtmlCanvas } from "./html/HtmlCanvas";
export { HtmlComponent } from "./html/HtmlComponent";
export { HtmlDocument } from "./html/HtmlDocument";
export { HtmlEvent } from "./html/HtmlEvent";
export { HtmlForm } from "./html/HtmlForm";
export { HtmlImage } from "./html/HtmlImage";
export { HtmlInput } from "./html/HtmlInput";
export { HtmlLink } from "./html/HtmlLink";
export { HtmlList } from "./html/HtmlList";
export { HtmlMedia } from "./html/HtmlMedia";
export { HtmlObject } from "./html/HtmlObject";
export { HtmlSelect } from "./html/HtmlSelect";
export type { HtmlSelectItem } from "./html/HtmlSelect";
export { HtmlSprite } from "./html/HtmlSprite";
export { HtmlStage } from "./html/HtmlStage";
export { HtmlText } from "./html/HtmlText";
export { HtmlVideo } from "./html/HtmlVideo";
export type { HtmlClass } from "./html/registry";

// bootstrap
export { run } from "./run";
export type { DocumentClass, RunOptions, RunHandle } from "./run";

// scene3d (cena 3D de alto nível sobre o Context3D)
export * from "./scene3d/index";

// interno: base dos clientes de tempo real, usada por stagescript/signalr
export { RealtimeClient as __RealtimeClient } from "./net/RealtimeClient";

// interno: ligação com stagescript/react
export { __reactBridge } from "./html/reactBridge";
