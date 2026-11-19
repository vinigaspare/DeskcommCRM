/**
 * Esqueleto das telas de Conhecimento (materiais, revisão e leitura): a fileira
 * no alto e cartões na altura dos que vão chegar, para a tela não pular.
 */
export default function CarregandoConhecimento() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <span className="ds-esqueleto block h-11 w-full rounded-full md:w-80 lg:h-9" />
      <span className="ds-esqueleto block h-12 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <span key={i} className="ds-esqueleto block h-72 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
