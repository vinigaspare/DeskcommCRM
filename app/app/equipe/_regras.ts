/**
 * Nautilus, base E: as contas da tela do chat da equipe que não precisam de
 * tela para existir. Puras, para o teste digitar o caso e conferir a resposta.
 */

/** Hora se for hoje; dia e hora se não for. */
export function quandoFoi(iso: string, idioma: string, agora: Date = new Date()): string {
  const d = new Date(iso);
  const mesmoDia = d.toDateString() === agora.toDateString();
  return mesmoDia
    ? d.toLocaleTimeString(idioma, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString(idioma, {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** O número da pílula de não lidas: acima de 99 vira "99+". */
export function contagemCurta(n: number): string {
  return n > 99 ? "99+" : String(n);
}

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export type Presenca = "online" | "fora";

/**
 * A presença de uma pessoa a partir da lista de disponibilidade da equipe
 * (`/api/v1/attendants/availability`). Sem a lista, ou sem a pessoa nela, a
 * resposta é `null`: a tela não desenha ponto nenhum em vez de chutar "fora".
 */
export function presencaDe(
  userId: string,
  equipe: readonly { user_id: string; present: boolean }[] | undefined,
): Presenca | null {
  const pessoa = equipe?.find((p) => p.user_id.toLowerCase() === userId.toLowerCase());
  if (!pessoa) return null;
  return pessoa.present ? "online" : "fora";
}

/**
 * O botão "@" do campo: põe um arroba onde o cursor está e devolve o texto e a
 * posição nova. O gatilho da menção (`resolverMencao`) só abre a lista com o
 * arroba no começo ou depois de um separador, então entra um espaço antes
 * quando o cursor está colado numa palavra.
 */
export function inserirArroba(texto: string, cursor: number): { texto: string; cursor: number } {
  const pos = Math.max(0, Math.min(cursor, texto.length));
  const anterior = texto.slice(0, pos);
  const colado = anterior.length > 0 && !/[\s([{]$/.test(anterior);
  const inserido = colado ? " @" : "@";
  return { texto: anterior + inserido + texto.slice(pos), cursor: pos + inserido.length };
}
