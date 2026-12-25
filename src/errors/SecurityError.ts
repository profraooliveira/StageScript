import { AS3Error, defineError } from "./AS3Error";

export class SecurityError extends AS3Error {}
defineError(SecurityError, "SecurityError");
