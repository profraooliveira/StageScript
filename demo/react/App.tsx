import { useRef, useState } from "react";
import { Sts, StsStage, useStsEvent } from "stagescript/react";
import Palco from "./Palco.sts";
import Painel from "./Painel.sts";
import Contador from "./Contador.sts";

export function App() {
  // nível 1: o palco, controlado e ouvido pelo React
  const [palco, setPalco] = useState<any>(null);
  const [quiques, setQuiques] = useState(0);
  const [parado, setParado] = useState(false);
  const painel = useRef<any>(null);

  useStsEvent(palco, "quique", () => {
    setQuiques(quiques + 1);
    painel.current?.registrar(`quique ${quiques + 1}`);
  });

  const alternar = () => {
    if (parado) palco.continuar();
    else palco.pausar();
    setParado(!parado);
  };

  return (
    <main>
      <section>
        <h2>Palco (.sts) no React</h2>
        <StsStage documentClass={Palco} width={480} height={200} backgroundColor={0x101828} onReady={(_stage, root) => setPalco(root)} />
        <p>
          <button id="alternar" onClick={alternar}>{parado ? "Continuar" : "Pausar"}</button>
          <button id="cor" onClick={() => palco.trocarCor()}>Trocar cor</button>
          Quiques: <output id="quiques">{quiques}</output>
        </p>
      </section>

      <section>
        <h2>Componente React usado dentro do .sts</h2>
        <Sts stsClass={Painel} ref={painel} />
      </section>

      <section>
        <h2>Componente escrito em .sts (experimental)</h2>
        <Contador passo={2} />
      </section>
    </main>
  );
}
