/**
 * Esqueleto da Memória: a fileira de Conhecimento, o título da região e os dois
 * cartões (documento e aprendizados) na altura dos que vão chegar.
 */
export default function CarregandoMemoria() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <span className="ds-esqueleto block h-11 w-full rounded-full md:w-80 lg:h-9" />
      <span className="ds-esqueleto block h-12 w-full rounded-xl md:w-2/3" />
      <span className="ds-esqueleto block h-[26rem] rounded-xl" />
      <span className="ds-esqueleto block h-64 rounded-xl" />
    </div>
  );
}
