/**
 * `stagescript/react`: StageScript dentro do React (e React dentro do `.sts`).
 * Só cliente: não funciona em Server Components nem em SSR.
 */
export { ReactOwnershipError } from "./ownership";
export { StsStage, type StsStageProps } from "./StsStage";
export { Sts, useStsObject, type StsProps } from "./Sts";
export type { StsClass } from "./attach";
export { useStsEvent, type StsEventSource, type StsEventTarget } from "./useStsEvent";
export { ReactComponent, type ReactProps } from "./ReactComponent";
/** EXPERIMENTAL (nível 3) */
export { Component } from "./Component";
export { __h, __Fragment } from "./jsx";
