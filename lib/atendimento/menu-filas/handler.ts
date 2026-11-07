/**
 * O MENU DE FILAS: consumidor de `message.received`.
 *
 * A primeira entrada de um episódio novo, numa conversa sem dono que a IA não vai
 * atender, recebe a mensagem do menu. A resposta com um número válido grava o setor
 * e libera o rodízio; a inválida recebe a mensagem de opção inválida, no máximo duas
 * vezes; depois disso, ou 30 minutos sem resposta, a conversa sai sem setor e vai
 * para o rodízio geral.
 *
 * O menu é resposta a quem acabou de escrever, como a de fora do horário: a janela
 * de disparo não barra, o espaçamento e o teto do número valem. Teto do dia estourado
 * não segura ninguém até a meia-noite: a conversa vai direto para o rodízio.
 *
 * Toda primeira mensagem de um episódio com o menu ligado deixa uma linha, mesmo
 * quando o menu não vale ali (`dispensado`). É ela que diz ao rodízio que pode seguir
 * (`rodizio.ts`), e é por isso que o consumidor não sai sem registrar.
 *
 * O envio não morre com a conversa presa: qualquer recusa tira do menu, e o prazo
 * (`fn_menu_fila_vencer`, no tick do rodízio) cobre o caso em que nem isso rodou.
 */
import { ApiError } from "@/lib/api/types";
import type { EventHandler, EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { logger } from "@/lib/logger";

import { depsDeProducao, type DepsDaResposta } from "../resposta-automatica/deps";
import { lerFatosDaEntrada } from "../resposta-automatica/fatos";
import { vetoDaRespostaAutomatica, type FatosDaEntrada } from "../resposta-automatica/guardas";
import {
  lerConfigMenuFilas,
  MAXIMO_DE_INVALIDAS,
  numeroDaResposta,
  opcoesVigentes,
  PRAZO_DO_MENU_MS,
  textoComOpcoes,
  type ConfigMenuFilas,
  type OpcaoComNome,
} from "./config";

export const MENU_DE_FILAS_HANDLER_KEY = "atendimento-menu-filas.v1";
export const MARCA_DO_MENU = "menu_de_filas";

const ADIAMENTO_DENTRO_DO_WEBHOOK_MS = 15_000;
const STATUS_ABERTOS = ["open", "pending", "claimed", "ai_handling"];

type Desfecho = Omit<HandlerResult, "consumer_key">;

interface LinhaDoMenu {
  id: string;
  status: string;
  invalid_attempts: number;
  menu_sent_at: string | null;
  deadline_at: string | null;
}

interface Contexto {
  deps: DepsDaResposta;
  org: string;
  config: ConfigMenuFilas;
  fatos: FatosDaEntrada;
  opcoes: OpcaoComNome[];
  agora: Date;
}

async function sair(c: Contexto, menu: string, status: "sem_escolha" | "prazo" | "encerrado", motivo: string): Promise<Desfecho> {
  const { error } = await c.deps.admin.rpc("fn_menu_fila_sair", {
    p_org: c.org,
    p_menu: menu,
    p_status: status,
    p_motivo: motivo,
  });
  if (error) throw new Error(`menu: saída: ${error.message}`);
  logger.info("[menu-filas] saiu do menu", { organization_id: c.org, status, motivo });
  return { status: "ok", detail: `${status}: ${motivo}` };
}

/** Manda uma pergunta do menu e renova o prazo: 30 minutos contam da última pergunta. */
async function perguntar(
  c: Contexto,
  menu: LinhaDoMenu,
  sufixo: string,
  corpo: string,
): Promise<Desfecho> {
  const canal = c.fatos.mensagem.channelSessionId;
  const ritmo = await c.deps.pacing.decide(c.org, canal, c.agora);
  if (!ritmo.liberado) {
    if (ritmo.motivo === "teto_diario") return sair(c, menu.id, "encerrado", "teto_diario");
    return { status: "retry", retry_at: ritmo.liberaEm.toISOString(), detail: `ritmo: ${ritmo.motivo}` };
  }
  let status: string;
  try {
    const enviada = await c.deps.envia(c.deps.admin, {
      organizationId: c.org,
      conversationId: c.fatos.mensagem.conversationId,
      chave: `menu-filas:${menu.id}:${sufixo}`,
      atorId: MENU_DE_FILAS_HANDLER_KEY,
      corpo,
      marca: { [MARCA_DO_MENU]: sufixo },
    });
    status = enviada.status;
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) return sair(c, menu.id, "encerrado", "envio_recusado");
    throw err;
  }
  if (status === "failed") return sair(c, menu.id, "encerrado", "envio_falhou");
  if (["sent", "delivered", "read"].includes(status)) {
    await c.deps.pacing.registraEnvio(c.org, canal, c.agora);
  }
  const { error } = await c.deps.admin
    .from("conversation_queue_menus")
    .update({
      menu_sent_at: menu.menu_sent_at ?? c.agora.toISOString(),
      deadline_at: new Date(c.agora.getTime() + PRAZO_DO_MENU_MS).toISOString(),
    })
    .eq("organization_id", c.org)
    .eq("id", menu.id)
    .eq("status", "aguardando");
  if (error) throw new Error(`menu: marca do envio: ${error.message}`);
  return { status: "ok", detail: `perguntou: ${sufixo}` };
}

/** A resposta de quem está no menu. */
async function responder(c: Contexto, menu: LinhaDoMenu): Promise<Desfecho> {
  const { fatos, org } = c;
  if (fatos.conversa.donoUserId || fatos.conversa.assigneeKind) {
    return sair(c, menu.id, "encerrado", "dono_manual");
  }
  const veto = vetoDaRespostaAutomatica(fatos);
  if (veto) return sair(c, menu.id, "encerrado", veto);
  // Rajada: o que o contato escreveu antes de o menu sair não é resposta ao menu. A
  // conta é pela chegada aqui: o relógio do provedor atrasado descartaria um "1" rápido.
  if (menu.menu_sent_at && fatos.mensagem.criadaEm.getTime() <= new Date(menu.menu_sent_at).getTime()) {
    return { status: "skipped", detail: "antes_do_menu" };
  }

  const escolhido = numeroDaResposta(fatos.mensagem.body);
  const opcao = c.opcoes.find((o) => o.numero === escolhido);
  if (opcao) {
    const { data, error } = await c.deps.admin.rpc("fn_menu_fila_escolher", {
      p_org: org,
      p_menu: menu.id,
      p_sector: opcao.setor_id,
    });
    if (error) throw new Error(`menu: escolha: ${error.message}`);
    if (data !== "setor_invalido") return { status: "ok", detail: `escolha: ${String(data)}` };
  }

  const { data: tentativa, error } = await c.deps.admin.rpc("fn_menu_fila_invalida", {
    p_org: org,
    p_menu: menu.id,
    p_mensagem: fatos.mensagem.id,
    p_limite: MAXIMO_DE_INVALIDAS,
  });
  if (error) throw new Error(`menu: resposta inválida: ${error.message}`);
  if (tentativa === null) return { status: "skipped", detail: "menu_resolvido" };
  if (tentativa === -1) return sair(c, menu.id, "sem_escolha", "respostas_invalidas");
  return perguntar(
    c,
    menu,
    `invalida:${String(tentativa)}`,
    textoComOpcoes(c.config.mensagem_invalida, c.opcoes),
  );
}

/** Houve outra entrada ANTES desta, neste episódio? */
async function jaEntrouNesteEpisodio(c: Pick<Contexto, "deps" | "org" | "fatos">): Promise<boolean> {
  const { data, error } = await c.deps.admin
    .from("messages")
    .select("id")
    .eq("organization_id", c.org)
    .eq("conversation_id", c.fatos.mensagem.conversationId)
    .eq("direction", "inbound")
    .eq("service_revision", c.fatos.conversa.serviceRevision)
    .neq("id", c.fatos.mensagem.id)
    .lt("sent_at", c.fatos.mensagem.sentAt.toISOString())
    .limit(1);
  if (error) throw new Error(`menu: entradas do episódio: ${error.message}`);
  return ((data ?? []) as unknown[]).length > 0;
}

export async function aplicarMenuDeFilas(
  deps: DepsDaResposta,
  row: Pick<EventRow, "organization_id" | "payload">,
): Promise<Desfecho> {
  const org = row.organization_id;
  const messageId = typeof row.payload.message_id === "string" ? row.payload.message_id : null;
  if (!messageId) return { status: "skipped", detail: "evento_sem_mensagem" };

  const { data: organizacao, error: erroDaOrg } = await deps.admin
    .from("organizations")
    .select("settings")
    .eq("id", org)
    .maybeSingle();
  if (erroDaOrg) throw new Error(`menu: leitura da organização: ${erroDaOrg.message}`);
  const settings = (organizacao as { settings?: Record<string, unknown> | null } | null)?.settings ?? null;
  const config = lerConfigMenuFilas(settings);
  // O caminho de toda empresa que não ligou: uma leitura por chave e mais nada.
  if (!config.ativo) return { status: "skipped", detail: "desligado" };
  if (!(await moduloLigado(deps.admin, "setores"))) return { status: "skipped", detail: "modulo_desligado" };

  const agora = deps.agora();
  if (deps.origemDoDreno() === "request") {
    return {
      status: "retry",
      retry_at: new Date(agora.getTime() + ADIAMENTO_DENTRO_DO_WEBHOOK_MS).toISOString(),
      detail: "adiado: dreno dentro do webhook",
    };
  }

  const fatos = await lerFatosDaEntrada(deps.admin, {
    organizationId: org,
    messageId,
    settings,
    haAgente: (canal) => deps.haAgenteNoNumero(org, canal),
  });
  if (!fatos) return { status: "skipped", detail: "mensagem_inexistente" };
  if (fatos.mensagem.direction !== "inbound") return { status: "skipped", detail: "nao_e_entrada" };
  if (fatos.mensagem.type === "reaction" || fatos.mensagem.type === "system") {
    return { status: "skipped", detail: "nao_e_conversa" };
  }
  // Nota de pesquisa e mensagem de episódio velho não abrem nem respondem menu.
  if (fatos.mensagem.serviceRevision !== fatos.conversa.serviceRevision) {
    return { status: "skipped", detail: "outro_episodio" };
  }

  const { data: setores, error: erroDosSetores } = await deps.admin
    .from("attendant_sectors")
    .select("id, name")
    .eq("organization_id", org);
  if (erroDosSetores) throw new Error(`menu: setores: ${erroDosSetores.message}`);
  const opcoes = opcoesVigentes(config, (setores ?? []) as Array<{ id: string; name: string }>);
  const c: Contexto = { deps, org, config, fatos, opcoes, agora };

  const { data: existente, error: erroDaLinha } = await deps.admin
    .from("conversation_queue_menus")
    .select("id, status, invalid_attempts, menu_sent_at, deadline_at")
    .eq("organization_id", org)
    .eq("conversation_id", fatos.mensagem.conversationId)
    .eq("service_revision", fatos.conversa.serviceRevision)
    .maybeSingle();
  if (erroDaLinha) throw new Error(`menu: leitura do episódio: ${erroDaLinha.message}`);
  let menu = existente as LinhaDoMenu | null;

  if (!menu) {
    const motivoParaNaoAbrir =
      (fatos.conversa.donoUserId || fatos.conversa.assigneeKind ? "tem_dono" : null) ??
      (STATUS_ABERTOS.includes(fatos.conversa.status) ? null : "conversa_encerrada") ??
      vetoDaRespostaAutomatica(fatos) ??
      (opcoes.length === 0 ? "sem_opcao_valida" : null) ??
      ((await jaEntrouNesteEpisodio(c)) ? "nao_e_a_primeira_entrada" : null);

    const { data: aberto, error } = await deps.admin.rpc("fn_menu_fila_abrir", {
      p_org: org,
      p_conversation: fatos.mensagem.conversationId,
      p_revision: fatos.conversa.serviceRevision,
      p_status: motivoParaNaoAbrir ? "dispensado" : "aguardando",
      p_motivo: motivoParaNaoAbrir,
      p_prazo: new Date(agora.getTime() + PRAZO_DO_MENU_MS).toISOString(),
    });
    if (error) throw new Error(`menu: abertura: ${error.message}`);
    menu = aberto as LinhaDoMenu | null;
    if (!menu) return { status: "skipped", detail: "conversa_mudou" };
    if (menu.status !== "aguardando") {
      return { status: "skipped", detail: `dispensado: ${motivoParaNaoAbrir ?? "ja_resolvido"}` };
    }
  }

  if (menu.status !== "aguardando") return { status: "skipped", detail: "menu_resolvido" };
  // O menu foi aberto e ainda não saiu (pacing, ou a rodada caiu): manda agora.
  if (!menu.menu_sent_at) {
    if (opcoes.length === 0) return sair(c, menu.id, "encerrado", "sem_opcao_valida");
    return perguntar(c, menu, "menu", textoComOpcoes(config.mensagem, opcoes));
  }
  return responder(c, menu);
}

export const menuDeFilasHandler: EventHandler = {
  key: MENU_DE_FILAS_HANDLER_KEY,
  // Sai para fora: organização parada não manda mensagem. A conversa fica para o
  // rodízio, que também não roda enquanto a empresa está parada.
  naOrgParada: "pula",
  events: ["message.received"],
  async handle(row): Promise<HandlerResult> {
    try {
      const desfecho = await aplicarMenuDeFilas(await depsDeProducao(), row);
      return { consumer_key: MENU_DE_FILAS_HANDLER_KEY, ...desfecho };
    } catch (err) {
      return {
        consumer_key: MENU_DE_FILAS_HANDLER_KEY,
        status: "error",
        detail: err instanceof Error ? err.message.slice(0, 200) : String(err),
      };
    }
  },
};
