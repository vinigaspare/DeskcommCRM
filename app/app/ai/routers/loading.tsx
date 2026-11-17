/**
 * Esqueleto de Roteadores (lista e editor): cartões na altura dos que vão
 * chegar.
 */
export default function CarregandoRoteadores() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <span key={i} className="ds-esqueleto block h-40 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
