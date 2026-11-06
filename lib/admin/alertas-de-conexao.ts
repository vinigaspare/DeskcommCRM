/**
 * Quais conexões o painel da plataforma trata como problema.
 *
 * `channel_sessions.status` só admite STARTING, SCAN_QR_CODE, WORKING, STOPPED e
 * FAILED. O filtro antigo procurava `ban_suspected`, `disconnected_unexpected` e
 * `disconnected`, valores que o CHECK recusa: o cartão ficava em zero e nenhum
 * alerta nascia, com a conexão caída ou não.
 *
 * FAILED é queda que ninguém pediu e fica até alguém resolver. STOPPED pode ser
 * decisão do operador, então só avisa nas últimas 24 horas. Canal arquivado saiu
 * de uso e não avisa, seja qual for o status que ficou nele.
 */
export const STATUS_DE_CONEXAO_COM_PROBLEMA = ["FAILED", "STOPPED"] as const;

const JANELA_DE_CONEXAO_PARADA_MS = 24 * 60 * 60 * 1000;

/** Argumento de `.or()`. Vale junto de `.is("archived_at", null)`. */
export function filtroDeConexaoComProblema(agora: Date): string {
  const corte = new Date(agora.getTime() - JANELA_DE_CONEXAO_PARADA_MS).toISOString();
  return `status.eq.FAILED,and(status.eq.STOPPED,updated_at.gt.${corte})`;
}

export function mensagemDaConexaoComProblema(status: string, motivo: string | null): string {
  const base = status === "FAILED" ? "Conexão caiu" : "Conexão parada";
  return motivo ? `${base}: ${motivo}` : base;
}
