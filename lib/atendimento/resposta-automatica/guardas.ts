/**
 * QUEM NÃO RECEBE MENSAGEM AUTOMÁTICA DO ATENDIMENTO HUMANO: as guardas comuns à
 * resposta de fora do horário e ao menu de filas. Puro.
 *
 * Esses dois recursos só falam com quem acabou de escrever e só onde a IA não
 * vai falar. A pergunta "a IA atende esta conversa?" é a mesma nos dois, e por
 * isso mora aqui uma vez: duas cópias divergem na primeira exceção nova.
 */
import { ehPedidoDeOptOut } from "@/lib/opt-out/deteccao";

export interface FatosDaEntrada {
  mensagem: {
    id: string;
    direction: string;
    type: string | null;
    body: string | null;
    sentAt: Date;
    /** Quando entrou aqui, pelo relógio do nosso banco, não pelo do provedor. */
    criadaEm: Date;
    conversationId: string;
    contactId: string;
    channelSessionId: string;
    serviceRevision: number | null;
  };
  conversa: {
    isGrupo: boolean;
    status: string;
    donoUserId: string | null;
    assigneeKind: string | null;
    serviceRevision: number;
    /** O último encerramento: o episódio em curso começa depois dele. */
    encerradaEm: Date | null;
  };
  contato: {
    bloqueado: boolean;
    anonimizado: boolean;
    pessoal: boolean;
    forceHuman: boolean;
    aiOptOut: boolean;
  };
  /** A mensagem é a nota de uma pesquisa de satisfação (não é conversa nova). */
  notaDePesquisa: boolean;
  /** O telefone é do número interno de avisos, ou de uma conexão desta organização. */
  numeroInterno: boolean;
  /** Canal desligado pelo operador, ou arquivado: não envia nada. */
  canalForaDoAr: boolean;
  /** Canal em modo de teste e o contato fora da lista: o envio seria recusado. */
  bloqueadoPeloModoDeTeste: boolean;
  /** Há agente em execução para este número (`haQuemAtendaASessao`, sem pausados). */
  haAgenteNoNumero: boolean;
  /** `settings.ai_dispatch_mode = 'external'`: o dono da conversa é um agente de fora. */
  agenteExterno: boolean;
}

/**
 * A IA vai atender esta conversa? É a pergunta que separa os dois mundos e impede
 * o contato de receber a resposta da organização e o aviso do agente ao mesmo
 * tempo.
 *
 * `force_human` e `ai_opt_out` (a mesma marca, a primeira temporária e a segunda
 * permanente) tiram a IA mesmo com agente publicado. Conversa silenciada ou com
 * dono humano num número que TEM agente continua contando como "IA do número":
 * o silêncio vence sozinho, e apagar essa fronteira faria um turno e uma resposta
 * automática saírem juntos na virada do prazo.
 */
export function iaAtendeAConversa(
  f: Pick<FatosDaEntrada, "haAgenteNoNumero" | "agenteExterno"> & {
    contato: Pick<FatosDaEntrada["contato"], "forceHuman" | "aiOptOut">;
  },
): boolean {
  if (f.contato.forceHuman || f.contato.aiOptOut) return false;
  return f.haAgenteNoNumero || f.agenteExterno;
}

/**
 * Por que esta mensagem NÃO recebe resposta automática, ou `null` se pode.
 *
 * O opt-out é lido do TEXTO além do cadastro: `message.received` é emitido no
 * INSERT, antes de `aplicarOptOut` gravar `is_blocked`, então o "parar" desta
 * mensagem pode chegar aqui com o contato ainda desbloqueado.
 */
export function vetoDaRespostaAutomatica(f: FatosDaEntrada): string | null {
  if (f.mensagem.direction !== "inbound") return "nao_e_entrada";
  if (f.mensagem.type === "reaction" || f.mensagem.type === "system") return "nao_e_conversa";
  if (f.conversa.isGrupo) return "grupo";
  if (f.contato.bloqueado) return "contato_bloqueado";
  if (ehPedidoDeOptOut(f.mensagem.body)) return "pediu_para_sair";
  if (f.contato.anonimizado) return "contato_anonimizado";
  if (f.contato.pessoal) return "contato_pessoal";
  if (f.numeroInterno) return "numero_interno";
  if (f.notaDePesquisa) return "nota_de_pesquisa";
  if (f.canalForaDoAr) return "canal_fora_do_ar";
  if (iaAtendeAConversa(f)) return "ia_atende";
  if (f.bloqueadoPeloModoDeTeste) return "modo_de_teste";
  return null;
}
