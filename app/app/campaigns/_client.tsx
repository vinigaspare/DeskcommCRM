"use client";
/**
 * A tela de Campanhas (PRD §24), em mestre e detalhe.
 *
 * No computador: a lista à esquerda e, à direita, a primeira campanha já aberta.
 * No celular: só a lista, e cada linha leva à tela da campanha. A lista em si
 * mora em `_components/ListaLateralDeCampanhas.tsx`; o painel da campanha, em
 * `[id]/_client.tsx`.
 */
import { MolduraDeCampanhas } from "./_components/MolduraDeCampanhas";
import { EsqueletoDoPainel, PainelDaCampanha } from "./[id]/_client";

export function ListaDeCampanhas() {
  return (
    <MolduraDeCampanhas
      abertaId={null}
      painel={(id) => <PainelDaCampanha key={id} id={id} />}
      esqueletoDoPainel={<EsqueletoDoPainel />}
    />
  );
}
