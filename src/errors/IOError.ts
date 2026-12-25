import { AS3Error, defineError } from "./AS3Error";

export class IOError extends AS3Error {}
defineError(IOError, "IOError", "stagescript.errors.IOError");
