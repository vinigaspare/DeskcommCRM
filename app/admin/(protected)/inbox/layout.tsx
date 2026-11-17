import type { ReactNode } from "react";
import { InboxList } from "./_components/InboxList";
import { MolduraDaCaixa } from "./_components/MolduraDaCaixa";

/**
 * Lista de conversas à esquerda e, à direita, o que a página filha desenhar
 * (a conversa com o painel do contato, ou o convite para escolher uma).
 * A lista está sempre montada; a moldura decide o que cabe em cada largura.
 */
export default function AdminInboxLayout({ children }: { children: ReactNode }) {
  return <MolduraDaCaixa lista={<InboxList />}>{children}</MolduraDaCaixa>;
}
