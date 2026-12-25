# Referência: o que existe

Gerado a partir das exportações de `src/index.ts`. A semântica segue a documentação do AS3; aqui estão as classes e as diferenças conhecidas.

| Pacote | Disponível |
|---|---|
| `stagescript.display` | `Bitmap`, `BitmapData`, `BlendMode`, `CapsStyle`, `DisplayObject`, `DisplayObjectContainer`, `FrameLabel`, `GradientType`, `Graphics`, `InteractiveObject`, `JointStyle`, `Library`¹, `LineScaleMode`, `Loader`, `LoaderInfo`, `MovieClip`, `PixelSnapping`, `Scene`, `Shape`, `SimpleButton`, `SpreadMethod`, `Sprite`, `Stage`, `Stage3D`, `StageAlign`, `StageDisplayState`, `StageQuality`, `StageScaleMode` |
| `stagescript.display3D` | `Context3D` e as constantes `Context3D*`, `IndexBuffer3D`, `Program3D`, `VertexBuffer3D` |
| `stagescript.display3D.textures` | `Texture`, `CubeTexture`, `TextureBase` |
| `stagescript.events` | `Event`, `EventDispatcher`, `IEventDispatcher`, `EventPhase`, `ErrorEvent`, `FocusEvent`, `IOErrorEvent`, `KeyboardEvent`, `MouseEvent`, `ProgressEvent`, `TextEvent`, `TimerEvent` |
| `stagescript.geom` | `ColorTransform`, `Matrix`, `Matrix3D`, `Orientation3D`, `PerspectiveProjection`, `Point`, `Rectangle`, `Transform`, `Utils3D`, `Vector3D` |
| `stagescript.media` | `Sound`, `SoundChannel`, `SoundMixer`, `SoundTransform` |
| `stagescript.net` | `URLRequest`, `URLRequestMethod`, `URLLoader`, `URLLoaderDataFormat`, `URLVariables`, `SharedObject`, `SharedObjectFlushStatus`, `navigateToURL`, `Json`, `JsonError`, `HttpClient`, `HttpRequest`, `HttpResponse`, `HttpError`, `NetError`, `IRealtimeClient`, `WebSocketClient`, `RealtimeEvent`, `RealtimeState`, `RealtimeError`, `SignalRClient`² ([JSON e HTTP](11-json-e-http.md), [tempo real](12-tempo-real.md)) |
| `stagescript.text` | `TextField`, `TextFieldAutoSize`, `TextFieldType`, `TextFormat`, `TextFormatAlign` |
| `stagescript.ui` | `Keyboard`, `Mouse`, `MouseCursor` |
| `stagescript.utils` | `Dictionary`, `Timer`, `getTimer`, `getDefinitionByName`, `getQualifiedClassName`, `getQualifiedSuperclassName`, `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` |
| `stagescript.errors` | `ArgumentError`, `DefinitionError`, `EOFError`, `IllegalOperationError`, `IOError`, `SecurityError`, `VerifyError` |
| `stagescript.utils3D`¹ | `AGALMiniAssembler`, `PerspectiveMatrix3D` |
| `stagescript.html`¹ | `Html`, `HtmlObject`, `HtmlSprite`, `HtmlDocument`, `HtmlStage`, `HtmlComponent`, `HtmlMovieClip`, `HtmlImage`, `HtmlButton`, `HtmlInput`, `HtmlSelect`, `HtmlForm`, `HtmlLink`, `HtmlText`, `HtmlList`, `HtmlMedia`, `HtmlVideo`, `HtmlAudio`, `HtmlCanvas`, `HtmlEvent` |

¹ extensão do StageScript (no AS3 as utilidades de AGAL eram uma biblioteca à parte).

² Entrada separada `stagescript/signalr`: importe pelo nome (`import stagescript.net.*` não a traz) e instale `@microsoft/signalr`.

## Limitações conhecidas

| Área | Limitação |
|---|---|
| `MovieClip` | fora do palco não avança |
| `colorTransform` de um objeto de exibição | multiplicadores e offsets valem no desenho 2D. Cor sólida (`color = …`) é barata; os demais ajustes leem os pixels do objeto a cada quadro (evite em áreas grandes) e não se aplicam a imagem de outra origem sem CORS. `BitmapData.draw` fora do navegador ignora |
| `filters` | guardados, sem efeito visual |
| `z`, `rotationX/Y` no 2D | guardados, ignorados no desenho |
| `Graphics.drawTriangles` | `uvtData` ignorado: usa o preenchimento atual |
| Áudio | `pan` sem efeito; precisa de gesto do usuário |
| Vídeo | seek por quadro aproximado |
| `Loader` | só imagens |
| `Sound.bytesLoaded` / `Loader` bytes | estimados; o navegador não informa |
| `SharedObject` | `localStorage`, dados em JSON |
| Stage3D | só AGAL 1; sem stencil |
| `BitmapData.draw` fora do navegador | compõe só Bitmaps |

Veja também o que a [linguagem não suporta](02-linguagem.md#não-suportado).
