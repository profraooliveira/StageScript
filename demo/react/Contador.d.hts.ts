import * as __ext0 from "stagescript/react";
type int = number;
type uint = number;
type __Fn = (...args: any[]) => any;
type __Object = any;
interface __Interface<T> { new (...args: any[]): T; prototype: T }
declare namespace __Contador {
  import Component = __ext0.Component;
  export class Contador extends Component {
      readonly props: {
          passo?: int;
          children?: any;
      };
      passo: int;
      private total;
      private somar;
      render(): any;
  }
}
export import Contador = __Contador.Contador;
export default Contador;
