import { AS3Error, defineError } from "./AS3Error";

export class ArgumentError extends AS3Error {}
defineError(ArgumentError, "ArgumentError");
