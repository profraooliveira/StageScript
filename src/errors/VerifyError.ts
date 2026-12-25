import { AS3Error, defineError } from "./AS3Error";

export class VerifyError extends AS3Error {}
defineError(VerifyError, "VerifyError");
