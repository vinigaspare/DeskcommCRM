/**
 * Esqueleto de Skills: o cartão das instaladas e o do catálogo, na altura dos
 * que vão chegar.
 */
export default function CarregandoSkills() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <span className="ds-esqueleto block h-72 rounded-xl" />
      <span className="ds-esqueleto block h-80 rounded-xl" />
    </div>
  );
}
