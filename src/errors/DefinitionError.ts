import { AS3Error, defineError } from "./AS3Error";

export class DefinitionError extends AS3Error {}
defineError(DefinitionError, "DefinitionError");
