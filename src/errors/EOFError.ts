import { defineError } from "./AS3Error";
import { IOError } from "./IOError";

export class EOFError extends IOError {}
defineError(EOFError, "EOFError", "stagescript.errors.EOFError");
