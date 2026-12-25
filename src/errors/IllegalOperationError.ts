import { AS3Error, defineError } from "./AS3Error";

export class IllegalOperationError extends AS3Error {}
defineError(IllegalOperationError, "IllegalOperationError", "stagescript.errors.IllegalOperationError");
