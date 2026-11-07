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
import { MARCA_DA_RESPOSTA } from "../horario/handler";
import { lerFatosDaEntrada, type RespostaEnviada } from "../resposta-automatica/fatos";
import { vetoDaRespostaAutomatica, type FatosDaEntrada } from "../resposta-automatica/guardas";
import {
  INTERVALO_ENTRE_INVALIDAS_S,
  lerConfigMenuFilas,
  MAXIMO_DE_INVALIDAS,
  numeroDaResposta,
  opcoesVigentes,
  PRAZO_DO_MENU_MS,
  textoComOpcoes,
  type ConfigMenuFilas,
  type OpcaoComNome,
} from "./config";
import { setoresDoMenu } from "./setores";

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

/**
 * O vigia do canal reenvia automação presa em `queued` quando a sessão volta. Sem
 * isto, o cliente receberia o menu de um atendimento que já foi para o rodízio.
 */
async function retirarMensagemRetida(c: Contexto, mensagemId: string): Promise<void> {
  const { error } = await c.deps.admin
    .from("messages")
    .update({
      status: "failed",
      error_code: "menu_de_filas_retirado",
      error_message: "O canal estava fora do ar e o menu não chegou a sair.",
    })
    .eq("organization_id", c.org)
    .eq("id", mensagemId)
    .eq("status", "queued");
  if (error) {
    logger.warn("[menu-filas] mensagem retida não foi retirada", {
      organization_id: c.org,
      detail: error.message.slice(0, 160),
    });
  }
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
  let enviada: RespostaEnviada;
  try {
    enviada = await c.deps.envia(c.deps.admin, {
      organizationId: c.org,
      conversationId: c.fatos.mensagem.conversationId,
      chave: `menu-filas:${menu.id}:${sufixo}`,
      atorId: MENU_DE_FILAS_HANDLER_KEY,
      corpo,
      marca: { [MARCA_DO_MENU]: sufixo },
    });
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) return sair(c, menu.id, "encerrado", "envio_recusado");
    throw err;
  }
  if (enviada.status === "failed") return sair(c, menu.id, "encerrado", "envio_falhou");
  // Retida porque o canal está fora do ar: ninguém leu o menu, e a conversa não pode
  // esperar 30 minutos por ele.
  if (enviada.status === "queued" && enviada.metadata?.queued_reason) {
    await retirarMensagemRetida(c, enviada.id);
    return sair(c, menu.id, "encerrado", "canal_fora_do_ar");
  }
  if (["sent", "delivered", "read"].includes(enviada.status)) {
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
  // Responder pela tela ou pelo celular não atribui dono, mas alguém já está atendendo.
  if (await pessoaRespondeuDepoisDoMenu(c, menu)) {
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
    p_quando: fatos.mensagem.criadaEm.toISOString(),
    p_intervalo_s: INTERVALO_ENTRE_INVALIDAS_S,
  });
  if (error) throw new Error(`menu: resposta inválida: ${error.message}`);
  if (tentativa === null) return { status: "skipped", detail: "menu_resolvido" };
  if (tentativa === 0) return { status: "skipped", detail: "dentro_do_intervalo" };
  if (tentativa === -1) return sair(c, menu.id, "sem_escolha", "respostas_invalidas");
  return perguntar(
    c,
    menu,
    `invalida:${String(tentativa)}`,
    textoComOpcoes(c.config.mensagem_invalida, c.opcoes),
  );
}

/** Saída de uma pessoa, pelo CRM ou pelo celular, depois que o menu saiu. */
async function pessoaRespondeuDepoisDoMenu(c: Contexto, menu: LinhaDoMenu): Promise<boolean> {
  if (!menu.menu_sent_at) return false;
  const { data, error } = await c.deps.admin
    .from("messages")
    .select("id")
    .eq("organization_id", c.org)
    .eq("conversation_id", c.fatos.mensagem.conversationId)
    .eq("direction", "outbound")
    .in("sent_via", ["user", "crm", "external_device"])
    .gt("created_at", menu.menu_sent_at)
    .limit(1);
  if (error) throw new Error(`menu: saídas depois do menu: ${error.message}`);
  return ((data ?? []) as unknown[]).length > 0;
}

/**
 * Já saiu alguma mensagem neste episódio, de pessoa, campanha, follow-up ou agente?
 * Então o contato está respondendo a ela: um "1" pedido por um follow-up não pode
 * receber o menu. O episódio conta do último encerramento, e não de
 * `service_started_at`, porque a primeira entrada grava esse campo com a própria hora
 * e deixaria de fora o que saiu antes dela.
 *
 * Não contam as mensagens automáticas que não abrem conversa: a resposta de fora do
 * horário, o próprio menu e a pesquisa de satisfação de quem encerrou.
 */
async function jaSaiuNesteEpisodio(c: Pick<Contexto, "deps" | "org" | "fatos">): Promise<boolean> {
  let consulta = c.deps.admin
    .from("messages")
    .select("metadata")
    .eq("organization_id", c.org)
    .eq("conversation_id", c.fatos.mensagem.conversationId)
    .eq("direction", "outbound");
  if (c.fatos.conversa.encerradaEm) {
    consulta = consulta.gt("sent_at", c.fatos.conversa.encerradaEm.toISOString());
  }
  const { data, error } = await consulta.order("sent_at", { ascending: false }).limit(50);
  if (error) throw new Error(`menu: saídas do episódio: ${error.message}`);
  return ((data ?? []) as Array<{ metadata: Record<string, unknown> | null }>).some(({ metadata }) => {
    const m = metadata ?? {};
    return !m[MARCA_DA_RESPOSTA] && !m[MARCA_DO_MENU] && m.source !== "csat";
  });
}

/**
 * Por que não mandar o menu agora, ou `null`. Vale na abertura e de novo antes de
 * mandar um menu adiado: entre as duas, alguém pode ter assumido ou o contato sair.
 */
async function motivoParaNaoPerguntar(c: Contexto): Promise<string | null> {
  const { fatos, opcoes } = c;
  if (fatos.conversa.donoUserId || fatos.conversa.assigneeKind) return "tem_dono";
  if (!STATUS_ABERTOS.includes(fatos.conversa.status)) return "conversa_encerrada";
  const veto = vetoDaRespostaAutomatica(fatos);
  if (veto) return veto;
  if (opcoes.length === 0) return "sem_opcao_valida";
  return (await jaSaiuNesteEpisodio(c)) ? "ja_saiu_mensagem_no_episodio" : null;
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
  // O caminho de toda empresa que não ligou: uma leitura por chave e mais nada. Sem
  // `detail`, de propósito: o dreno grava o `detail` do `skipped` em `last_error`.
  if (!config.ativo) return { status: "skipped" };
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

  const opcoes = opcoesVigentes(config, await setoresDoMenu(deps.admin, org));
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
  const abertoAgora = !menu;

  if (!menu) {
    const motivoParaNaoAbrir =
      (await motivoParaNaoPerguntar(c)) ??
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
    // Adiado: o mundo pode ter mudado desde a abertura, e os fatos acima são de agora.
    const motivo = abertoAgora ? null : await motivoParaNaoPerguntar(c);
    if (motivo) return sair(c, menu.id, "encerrado", motivo);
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
