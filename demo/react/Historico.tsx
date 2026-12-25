/** Um componente React comum; o `Painel.sts` o usa como objeto. */
export function Historico({ itens, onLimpar }: { itens: string[]; onLimpar?: () => void }) {
  return (
    <div>
      <button id="limpar" onClick={() => onLimpar?.()}>Limpar</button>
      <ul id="historico">
        {itens.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
