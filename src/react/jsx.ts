/** O que a marcação de um `.sts` chama. Uso do compilador, não escreva à mão. */
import * as React from "react";

export function __h(type: any, props: any, ...children: any[]): React.ReactElement {
  return React.createElement(type, props, ...children);
}

export declare namespace __h {
  export import JSX = React.JSX;
}

export const __Fragment: typeof React.Fragment = React.Fragment;
