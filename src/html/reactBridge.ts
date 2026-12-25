/**
 * Acesso interno que `stagescript/react` precisa. É exportado pelo barril para que o pacote React
 * use a MESMA instância do runtime (registro de wrappers e laços de quadro) em vez de embutir outra.
 * Não é API pública.
 */
import { DisplayObject } from "../display/DisplayObject";
import { construct, guard, syncTree, wrappers } from "./registry";

export const __reactBridge = {
  construct,
  guard,
  syncTree,
  wrappers,
  broadcast: DisplayObject._broadcast,
};
