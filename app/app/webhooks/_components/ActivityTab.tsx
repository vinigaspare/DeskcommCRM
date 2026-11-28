"use client";

import { erroTecnicoConhecido, tipoDeErroConhecido } from "@/lib/automation/resultado-para-recibo";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import type { Locale } from "date-fns";
import * as React from "react";
import { toast } from "sonner";
import { formatDistanceToNowStrict } from "date-fns";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Check,
  X,
  SkipForward,
  ArrowsClockwise,
  PaperPlaneTilt,
  ClockCountdown,
} from "@/lib/ui/icons";
import { EmptyState } from "@/components/empty/EmptyState";
import { cn } from "@/lib/utils";
import {
  useAutomationRuns,
  useResendAutomationRun,
  type AutomationRuleRunRow,
  type AutomationRuleRunActionResult,
} from "@/hooks/webhooks/useAutomationRules";
import { ACTION_LABELS, type ActionType } from "./labels";
import { useT } from "@/hooks/i18n/useT";

function actionLabel(action: AutomationRuleRunActionResult, t: (texto: string) => string): string {
  // Nautilus: os passos de fluxo dizem o que fizeram, não só o nome.
  const detail = action.detail ?? {};
  if (action.type === "esperar") {
    const espera = typeof detail.espera === "string" ? ` ${t(detail.espera)}` : "";
    return `${t("Esperar")}${espera}`;
  }
  if (action.type === "se") {
    return detail.saida === "sim"
      ? t("Se: as condições valeram, seguiu pelo sim")
      : t("Se: as condições não valeram, seguiu pelo não");
  }
  return t(ACTION_LABELS[action.type as ActionType] ?? action.type);
}

function relativeCreatedAt(iso: string, locale: Locale): string {
  return formatDistanceToNowStrict(new Date(iso), { addSuffix: true, locale: locale });
}

function statusBadgeVariant(
  status: AutomationRuleRunRow["status"],
): "success" | "error" | "warning" | "info" {
  if (status === "success") return "success";
  if (status === "failed") return "error";
  if (status === "adiado" || status === "aguardando") return "info";
  return "warning";
}

function statusBadgeLabel(
  status: AutomationRuleRunRow["status"],
  t: (texto: string) => string,
): string {
  if (status === "success") return t("Sucesso");
  if (status === "failed") return t("Falhou");
  // "Aguardando envio", e não "Aguardando horário": desde que o agregador passou
  // a marcar `adiado` também quando a mensagem ficou na fila do canal (número
  // desconectado, transporte não configurado), o rótulo antigo afirmava uma
  // causa — o relógio — que muitas vezes não é a certa. A causa exata aparece
  // na linha da ação, logo abaixo, onde ela pode ser específica.
  if (status === "adiado") return t("Aguardando envio");
  if (status === "aguardando") return t("Esperando");
  return t("Parcial");
}

/**
 * POR QUE a ação não aconteceu, em português.
 *
 * Os motivos técnicos vinham no `detail.reason` e NUNCA chegavam à tela: o ícone
 * de "pulou" aparecia sozinho, e quem montou a automação ficava sem saber se o
 * contato estava bloqueado, sem telefone, ou se a regra simplesmente não tinha
 * a quem escrever. `explicacao` é a frase que o backend já monta quando conhece
 * o caso (ver lib/automation/desfecho-do-envio.ts); este mapa cobre os motivos
 * que nascem no próprio executor.
 */
const MOTIVO_DA_PARADA: Record<string, string> = {
  internal_error: "Não foi possível concluir a ação. Confira o código técnico nos detalhes.",
  no_contact: "Esse lead entrou sem contato vinculado, então não havia para quem escrever.",
  // Ação "Passar a conversa para a equipe".
  ja_com_a_equipe: "O cliente já estava com a equipe, então não havia o que passar.",
  sem_conversa: "O cliente não tem conversa aberta, então não havia o que passar.",
  // Nautilus (9922): a ação "Mandar evento para as plataformas".
  no_lead:
    "O evento não tinha negócio vinculado, então não havia o que mandar para as plataformas.",
  regra_inexistente:
    "A regra de evento escolhida não existe mais, ou não tem o gatilho Uma automação pediu. Abra a automação e escolha outra.",
  regra_de_evento_desligada:
    "A regra de evento escolhida está desligada em Conversões, Eventos para as plataformas.",
  // Nautilus 6.6: a ação "A IA liga para o contato" (motivos de `lib/voice/ligacao-ia/pode-ligar.ts`).
  sem_negocio_aberto:
    "O contato não tem negócio aberto, ou tem mais de um em funis diferentes: a IA não liga sem saber de qual negócio é a conversa.",
  sem_horario: "O horário de ligação da empresa não tem nenhum dia marcado.",
  empresa_suspensa: "A empresa está suspensa e não faz ligação.",
  sem_agente_de_voz: "Nenhum agente de voz está ativo. Ative um em IA › Agentes, no canal Voz.",
  sem_tronco: "Falta o tronco de telefonia. Cadastre em Ajustes › Trunk SIP.",
  sem_negocio: "A IA só liga para quem já é negócio da empresa.",
  sem_contato: "O negócio não tem um contato que possa receber ligação.",
  contato_marcado_pessoal: "O contato está marcado como pessoal.",
  contato_bloqueado: "O contato pediu para sair e está bloqueado.",
  recusou_ligacao: "O contato pediu para não receber ligação.",
  contato_sem_telefone: "O contato não tem telefone.",
  limite_do_dia: "A IA já ligou para este contato hoje.",
  pausa_por_resultado:
    "Numa ligação recente o contato disse que não tem interesse, ou o número estava errado. A IA espera antes de ligar de novo.",
  numero_excluido: "O número está na lista de exclusão da empresa.",
  sem_prova_de_presenca:
    "O contato nasceu de uma ligação recebida e ainda não confirmou o número (não escreveu nem falou numa ligação atendida). A ação automática espera.",
  contact_blocked: "O contato pediu para não receber mensagens (opt-out).",
  no_phone: "O contato não tem telefone cadastrado.",
  missing_config: "Falta preencher alguma configuração desta ação — abra a automação e revise.",
  fora_da_janela_de_envio:
    "Está fora da janela de envio configurada para esse número. A mensagem sai sozinha quando ela reabrir.",
  aguardando_o_canal: "A mensagem está na fila e sai assim que o canal aceitar.",
  sem_agente_publicado:
    "O agente escolhido não tem versão publicada. Publique-o em Agentes de IA para a automação poder usá-lo.",
  ia_indisponivel:
    "A IA não está configurada nesta instalação — cadastre uma chave em Provedores de IA.",
  texto_vazio: "A IA não devolveu texto. Revise o contexto que você escreveu para ela.",
  /*
   * Os motivos abaixo chegam à tela pelos mesmos dois canais que os de cima
   * (`detail.reason` e `action.error`) e NÃO tinham frase: quem opera a
   * automação lia o código cru. A lista não é mantida a olho —
   * `tests/unit/motivo-de-parada-tem-frase.test.ts` varre o que as ações emitem
   * e reprova motivo sem frase aqui, com arquivo e linha de quem o emitiu.
   */
  membro_indeterminado:
    "Não deu para saber quem atende este contato: a consulta ao sistema falhou na hora (rede ou banco), e não é erro de configuração. Tente de novo em alguns minutos.",
  user_not_in_org:
    "A pessoa escolhida como responsável não é atendente desta equipe. Escolha outra pessoa na automação.",
  invalid_owner:
    "A pessoa escolhida como responsável não pode atender — o papel dela é só de visualização. Escolha um atendente.",
  /* #2041 — o modo rodízio de `assign_owner`. Nascem em
     fn_automation_rodizio_atribuir e saem literais de lib/automation/actions/assign-owner.ts. */
  ninguem_disponivel:
    "Ninguém da fila do rodízio pode receber agora: todos estão pausados, saíram da equipe ou só visualizam. O lead ficou sem responsável.",
  fila_vazia:
    "A fila do rodízio desta automação está vazia. Abra a automação e escolha quem entra no rodízio.",
  sem_rodizio:
    "A automação foi alterada e não tem mais o rodízio que disparou esta ação. Nada foi atribuído.",
  lead_nao_encontrado:
    "O lead deste evento não foi encontrado nesta organização, então ninguém foi atribuído.",
  missing_input:
    "A ação não recebeu o que precisava (o lead do evento ou a pessoa configurada). Abra a automação e revise.",
  no_tags:
    "Esta ação não tem nenhuma etiqueta escolhida. Abra a automação e escolha pelo menos uma.",
  no_target: "O evento que disparou a regra não trouxe um lead nem um contato para etiquetar.",
  no_lead_or_contact: "O evento que disparou a regra não trouxe um lead para criar ou mover.",
  cross_pipeline_move_not_allowed:
    "Mover um lead para outro funil está desligado nesta organização.",
  /*
   * #2769 — o caso específico do ganho, com frase própria: a porta está aberta
   * (a ação é permitida em `lead.won`), então "mover para outro funil está
   * desligado" seria mentira. O diagnóstico é outro e o conserto é uma linha:
   * apontar a ação para o funil de pós-venda. Emitido por
   * lib/automation/actions/create-or-move-lead.ts como `error`, o mesmo canal
   * de `cross_pipeline_move_not_allowed` (canal cobrado pela guarda da #1090).
   */
  continuacao_exige_outro_funil:
    "A continuação de um negócio ganho só nasce em OUTRO funil. Aponte esta ação para o funil de pós-venda — nada foi movido.",
  lead_already_transferred_in_event:
    "Outra regra deste mesmo evento já levou o lead para outro funil. Vale a primeira regra; esta não transfere de novo.",
  flow_not_active:
    "O funil escolhido não está ativo, então a inscrição não foi feita. Ative o funil ou escolha outro na automação.",
  live_enrollment_exists:
    "O contato já está em um funil ativo — esta ação não inscreve duas vezes.",
  /* #2647 — o roteiro de ATENDIMENTO alcançado pela MESMA ação. Os dois motivos
     nascem em lib/automation/actions/start-message-flow.ts e chegam pelos
     mesmos dois canais (`detail.reason` e `action.error`). */
  banco_do_roteiro_indisponivel:
    "O roteiro de atendimento não começou: esta instalação não tem a conexão direta do banco configurada, e é por ela que o roteiro é conduzido. Configure-a e execute a regra de novo.",
  modulo_desligado:
    "O roteiro de atendimento não começou: o módulo Fluxos de atendimento está desligado nesta instalação.",
  roteiro_nao_iniciado:
    "O roteiro de atendimento não começou para este contato: o fluxo pode não estar publicado, o contato já pode ter um roteiro em andamento, ou já ter concluído este sem poder recomeçar.",
  consent_declined: "O contato não autorizou o recebimento de mensagens de marketing.",
  fora_do_pre_go_live:
    "O número deste canal ainda não entrou no pré-go-live, então a mensagem escrita pela IA não sai por ele.",
  numero_de_teste: "Este número está marcado como número de teste do canal.",
  fora_da_lista_de_teste:
    "Este número está fora da lista de teste do canal, então a mensagem escrita pela IA não sai por ele.",
  elegibilidade_indeterminada:
    "Não deu para saber se este número pode receber a mensagem da IA: a consulta falhou na hora (rede ou banco), e não é erro de configuração. Tente de novo em alguns minutos.",
  /*
   * #3274 — o veto da camada "valores e negociação só com a equipe" (#2877) na
   * MENSAGEM ESCRITA PELA IA. Nasce literal em
   * lib/automation/actions/send-ai-message.ts como `detail.reason`, o mesmo
   * código que a cadeia `before_send` usa; a conversa passa para a equipe.
   */
  commercial_requires_human:
    "Esta empresa deixou valores e negociação só com a equipe, e a mensagem escrita pela IA falava disso: ela não foi enviada e a conversa passou para o atendimento humano.",
  // A mesma parada quando o orquestrador RECUSOU a passagem
  // (`passagem_para_a_equipe: false`): a frase acima afirmaria um handoff que
  // não houve.
  commercial_requires_human_sem_passagem:
    "Esta empresa deixou valores e negociação só com a equipe, e a mensagem escrita pela IA falava disso: ela não foi enviada. A conversa não foi passada para a equipe nesta execução — abra a conversa e confira quem vai responder ao cliente.",
  missing_url: "Esta ação de webhook não tem endereço configurado. Abra a automação e preencha.",
  unknown_action:
    "A regra usa um tipo de ação que esta instalação não tem (pode ter saído em uma atualização). Abra a automação e escolha outra ação.",
  /* #2974 — a decisão do MOTOR (não de uma ação): a regra tem "no máximo uma
     vez por contato" e este contato já a executou. Nasce em
     lib/automation/engine.ts, no run que registra a decisão de não rodar. */
  uma_vez_por_contato:
    "Esta automação está configurada para rodar no máximo uma vez por contato, e este contato já passou por ela. Nada foi enviado agora e nada será.",
  /* Nautilus — por que uma execução parada numa espera não continuou. Nascem
     em lib/automation/esperas.ts, no fechamento da espera. */
  regra_desligada:
    "A automação foi pausada ou apagada durante a espera, então os passos seguintes não rodaram.",
  empresa_parada:
    "A empresa estava parada quando a espera terminou, então os passos seguintes não rodaram.",
  contato_pessoal:
    "O contato foi marcado como pessoal durante a espera, então os passos seguintes não rodaram.",
  contato_anonimizado:
    "O contato foi anonimizado durante a espera, então os passos seguintes não rodaram.",
  execucao_interrompida:
    "A continuação foi interrompida no meio. Para não mandar nada repetido, os passos seguintes não rodaram de novo.",
  // #1528 — o motor pula atribuir/mover nos gatilhos do trigger (laço).
  acao_fecharia_laco:
    "Neste gatilho esta ação não roda: atribuir responsável ou mover o lead dispararia a automação de novo, sem fim. Abra a automação e tire a ação.",
  /*
   * #1540 — a ação criar tarefa. Estes quatro não passam por literal nenhum
   * em lib/automation: nascem em lib/tarefas/criar-tarefa.ts como
   * `resultado.codigo` e chegam aqui pelo `reason` da ação (declaração em
   * ORIGENS, no teste da guarda). A guarda não os varre — o produtor só lê
   * propriedade chamada `reason`/`motivo`, e lá o nome é `codigo` —, então a
   * lista é escrita a mão aqui por quem conhece o caso: sem ela a tela
   * mostraria o código cru, que é o defeito da #1090.
   */
  sem_alvo:
    "A tarefa não foi criada: o evento que disparou a regra não trouxe um lead nem um contato para pendurar nela.",
  sem_dono:
    "A tarefa não foi criada: a pessoa escolhida como responsável não ficou resolvida para esta tarefa. Escolha outro responsável na automação.",
  titulo_vazio:
    "A tarefa não foi criada: o título ficou vazio depois de preencher os campos do texto. Escreva um título que não dependa só de dado que faltou.",
  falha:
    "A tarefa não foi criada: o banco recusou a gravação. Tente de novo em alguns minutos; se persistir, abra a tarefa na agenda para ver o detalhe.",
  /*
   * #1752 — o PLANO de tarefas. Mesmo caminho dos quatro acima: nasce em
   * `lib/tarefas/plano.ts` como `resultado.codigo` e chega pelo `reason` da
   * ação `apply_task_plan` (declaração em ORIGENS, no teste da guarda). Só
   * este é novo — os outros quatro já têm frase por virem do criar-tarefa.
   */
  plano_nao_encontrado:
    "O plano não foi aplicado: o plano escolhido nesta regra não existe mais na lista da organização. Abra a automação e escolha outro plano.",
  /* #1970 — a ação ai_decide. Estes quatro nascem aqui em lib/automation/actions/ai-decide.ts
     e chegam ao run por `detail.reason`/`action.error` (mesmo casal de canais da guarda). */
  custo_de_token_nao_registrado:
    "A ação não rodou: a regra foi gravada sem declarar o gasto de IA (custo_de_token). Corrija a regra pela API; este passo ainda não tem tela.",
  config_invalida:
    "A ação não rodou: a instrução ou as opções estão incompletas. Abra a automação e revise o texto e as alternativas.",
  escolha_fora_do_conjunto:
    "A IA devolveu uma opção que não está na lista desta ação, então nada foi executado. Corrija a instrução da regra para deixar as opções mais claras.",
  acao_alvo_desconhecida:
    "A opção escolhida aponta para uma ação que esta instalação não tem (pode ter saído em uma atualização). Abra a automação e escolha outra ação.",
  /* #2367 — o interruptor POR EMPRESA: o quinto motivo que nasce no mesmo arquivo,
     e o único que a tela pode consertar por aqui (o caminho está na própria frase). */
  ai_decide_desligado_na_empresa:
    "A ação não rodou: o interruptor desta empresa desligou todos os passos a IA decide, então o modelo não foi consultado e nada foi executado. Ligue o interruptor em Configurações, na tela Automações.",
  /* #2367 — o mesmo interruptor, mas ILEGÍVEL: erro de leitura não vira "ligado"
     (o operador pode ter desligado) nem "desligado" (a tela mentiria sobre quem). */
  ai_decide_interruptor_ilegivel:
    "A ação não rodou: não deu para ler agora o interruptor da IA desta empresa, então o modelo não foi consultado e nada foi executado. As próximas execuções tentam de novo.",
  /* vêm do decider (lib/automation/decider.ts) pelo mesmo `decisao.motivo`. */
  resposta_vazia:
    "A IA não devolveu nenhuma escolha entre as opções desta ação. Tente de novo ou corrija a instrução.",
  sem_json:
    "A IA respondeu fora do formato esperado e nada foi executado. Tente de novo em alguns minutos.",
  escolha_ausente:
    "A IA respondeu sem dizer qual opção escolher, então nada foi executado. Tente de novo ou corrija a instrução.",
  /*
   * Os motivos da ação 'Mensagem para a equipe' (notify_team, #2642): depois do
   * recorte do PR #2834 o aviso sai SÓ pelo WhatsApp do número cadastrado em
   * Avisos, então os motivos de e-mail que existiam aqui saíram com o caminho —
   * o e-mail para uma pessoa da equipe é o `send_email`, cujas frases estão no
   * bloco abaixo.
   */
  sem_numero_de_aviso_cadastrado:
    "O aviso à equipe não tem número cadastrado. Cadastre-o em IA › Aviso no WhatsApp.",
  canal_da_equipe_nao_encontrado:
    "O número cadastrado para avisar a equipe não está mais entre as conexões desta organização.",
  canal_sem_chave:
    "A conexão do número da equipe está sem credencial. Reconecte o número em Conexões.",
  telefone_da_equipe_invalido:
    "O telefone cadastrado para avisar a equipe não é válido para este canal. Corrija-o em IA › Aviso no WhatsApp.",
  whatsapp_falhou:
    "O canal do número da equipe recusou a mensagem agora. A automação tenta de novo no próximo disparo.",
  whatsapp_enviado: "A equipe foi avisada pelo WhatsApp.",
  canal_nao_suportado:
    "A regra guarda um canal que esta ação não envia. Abra a automação e salve de novo com o WhatsApp da equipe.",
  /* #2726 — a ação `send_email`. Os códigos nascem em
     lib/automation/actions/send-email.ts e chegam aos DOIS canais da tela:
     `detail.reason` nas recusas (pelo `para.motivo`, origem declarada em
     ORIGENS no teste da guarda — `no_contact`, `contact_blocked` e
     `consent_declined` já moravam aqui, `no_email` e `dono_sem_email` são
     novos) e `action.error` nos cinco códigos do provedor (pelo
     `codigoDaFalha`, literal no resultado). Sem frase aqui quem operava a
     automação lia o código cru.
     #2642 — o destinatário "membro da equipe" acrescenta os três motivos do
     vínculo conferido no envio (`sem_membro`, `membro_fora_da_equipe`,
     `membro_sem_email`) e `membro_indeterminado` quando a consulta não volta. */
  no_email: "O contato não tem e-mail cadastrado, então não havia endereço para onde enviar.",
  dono_sem_email:
    "O negócio não tem responsável com e-mail cadastrado, então não havia endereço para onde enviar. Escolha outro destinatário na automação.",
  dono_fora_da_equipe:
    "O responsável do negócio não faz mais parte da equipe, então o e-mail não foi enviado. Troque o responsável do negócio ou escolha outro destinatário na automação.",
  sem_membro:
    "A regra não tem a pessoa da equipe escolhida. Abra a automação e escolha quem deve receber.",
  membro_fora_da_equipe:
    "A pessoa escolhida não faz mais parte da equipe, então o e-mail não foi enviado. Escolha outra pessoa na automação.",
  membro_sem_email: "A pessoa escolhida não tem e-mail cadastrado no acesso dela.",
  email_nao_configurado:
    "Nenhum e-mail está configurado nesta instalação: ligue o servidor em Admin › E-mail ou conecte o serviço externo de envio.",
  email_recusado:
    "O servidor de e-mail recusou a mensagem. O detalhe técnico abaixo traz o motivo que o provedor devolveu.",
  email_limite_atingido:
    "O provedor de e-mail limitou os envios por causa do volume. Tente de novo mais tarde.",
  remetente_recusado:
    "O servidor recusou o endereço de quem envia. Confira o remetente em Admin › E-mail.",
  dominio_nao_verificado:
    "O domínio do remetente não está verificado na Resend. Verifique o domínio na conta Resend e tente de novo.",
  /* Nautilus (9915): as ações do Instagram. Nascem em
     lib/automation/actions/instagram.ts, como `detail.reason` (pulou) ou como
     `error` (falhou). */
  instagram_comentario_antigo:
    "O comentário tem mais de 7 dias, e a Meta não aceita resposta privada depois disso. Nada foi enviado.",
  instagram_conta_indisponivel:
    "A conta do Instagram desta automação não está mais conectada. Conecte de novo em Ajustes › Instagram.",
  instagram_erro_da_meta: "O Instagram recusou o envio. Tente de novo em instantes.",
  instagram_fora_da_janela:
    "A pessoa não falou com a conta nas últimas 24 h, e a Meta só aceita DM dentro dessa janela. Nada foi enviado.",
  instagram_ja_respondido: "Este comentário já recebeu resposta, então nada foi enviado de novo.",
  instagram_sem_comentario:
    "O evento não trouxe um comentário para responder. Esta ação só funciona com o gatilho de comentário no Instagram.",
  instagram_sem_destinatario:
    "Não havia para quem mandar a DM: o evento não trouxe a conta do Instagram de quem comentou ou escreveu.",
  instagram_token_invalido:
    "A Meta derrubou o acesso desta conta. Conecte de novo em Ajustes › Instagram.",
};

function explicacaoDe(
  action: AutomationRuleRunActionResult,
  t: (texto: string) => string,
): string | null {
  const detail = action.detail ?? {};
  // A vez do rodízio (#2041) leva nome e posição: a frase pronta em
  // `explicacao` muda a cada lead e nunca casaria com o dicionário. Traduz o
  // molde e só depois cola os valores.
  if (typeof detail.nome === "string" && typeof detail.posicao === "number") {
    return t("Vez de {nome}, posição {posicao} da fila do rodízio.")
      .replace("{nome}", detail.nome)
      .replace("{posicao}", String(detail.posicao));
  }
  if (typeof detail.explicacao === "string") return t(detail.explicacao);
  // O motivo chega por DOIS canais: `detail.reason` (quem monta o detalhe) e
  // `action.error` (quem devolve só o código — `user_not_in_org` e
  // `invalid_owner` são assim). Consultar só o primeiro deixava esses dois como
  // código cru na tela, mesmo com frase no mapa (issue #1090).
  const doDetalhe = typeof detail.reason === "string" ? detail.reason : null;
  const doErro = typeof action.error === "string" ? action.error : null;
  const motivo = doDetalhe ?? doErro;
  if (motivo && MOTIVO_DA_PARADA[motivo]) return t(MOTIVO_DA_PARADA[motivo]);
  // Exceção estruturada: o código continua no detalhe para suporte; a leitura
  // principal não pode virar ECONNRESET no lugar de uma frase para quem opera.
  if (tipoDeErroConhecido(detail.error_type) && erroTecnicoConhecido(detail.error_code)) {
    return t(MOTIVO_DA_PARADA.internal_error ?? "Essa ação não funcionou.");
  }
  return motivo;
}

/**
 * O detalhe técnico continua ajudando o suporte (#1090), com código e classe.
 * Mensagem livre de provedor pode citar e-mail/telefone (#3267); os novos
 * recibos passam pelo serializador antes de gravar, preservando motivos e IDs.
 * As duas grafias legadas (`erro`/`error`) continuam legíveis até o saneamento
 * do histórico. O texto principal em português permanece antes do detalhe.
 */
function detalheTecnicoDe(action: AutomationRuleRunActionResult): string | null {
  const detail = action.detail ?? {};
  if (erroTecnicoConhecido(detail.error_code)) {
    const classe = tipoDeErroConhecido(detail.error_type) ? detail.error_type : null;
    return [classe, detail.error_code].filter(Boolean).join(" · ");
  }
  for (const chave of ["erro", "error"]) {
    const valor = detail[chave];
    if (typeof valor === "string" && valor.trim()) return valor.trim();
  }
  return null;
}

function horarioDeRetorno(action: AutomationRuleRunActionResult, idioma: string): string | null {
  // Nautilus: a espera guarda a hora de continuar em `retomar_em`.
  const retryAt =
    action.detail?.retry_at ?? (action.type === "esperar" ? action.detail?.retomar_em : undefined);
  if (typeof retryAt !== "string") return null;
  const quando = new Date(retryAt);
  if (Number.isNaN(quando.getTime())) return null;
  return quando.toLocaleString(idioma, { dateStyle: "short", timeStyle: "short" });
}

function ActionLine({
  action,
  run,
}: {
  action: AutomationRuleRunActionResult;
  run: AutomationRuleRunRow;
}) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const resend = useResendAutomationRun();

  const icon =
    action.status === "success" ? (
      <Check className="h-4 w-4 shrink-0 text-success" />
    ) : action.status === "failed" ? (
      <X className="h-4 w-4 shrink-0 text-error" />
    ) : action.status === "postponed" ? (
      <ClockCountdown className="h-4 w-4 shrink-0 text-muted-foreground" />
    ) : (
      <SkipForward className="h-4 w-4 shrink-0 text-muted-foreground" />
    );

  // A explicação vale TAMBÉM em `failed` — era aqui que os motivos da ação de
  // IA (`sem_agente_publicado`, `ia_indisponivel`, `texto_vazio`) morriam: eles
  // chegam em `action.error` como CÓDIGO, o ramo de falha imprime `error` cru, e
  // o mapa de frases logo acima nunca era consultado. Escrever as frases e não
  // ligá-las é o mesmo que não tê-las.
  const esperando = action.type === "esperar" && action.status === "postponed";
  const explicacao = esperando
    ? t("A automação está parada aqui e continua sozinha.")
    : explicacaoDe(action, t);
  const detalheTecnico = detalheTecnicoDe(action);
  const retorno = horarioDeRetorno(action, tagDoIdioma);

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-sm">
        {icon}
        <span>{actionLabel(action, t)}</span>
      </div>
      {action.status === "failed" ? (
        // `action.error` é texto de fora (resposta do webhook externo) — sem
        // tamanho garantido. `flex-wrap` + `break-words` impedem que um erro
        // comprido empurre o botão "Reenviar" pra fora da tela.
        <div className="ml-6 flex flex-wrap items-center justify-between gap-2 rounded-sm bg-muted px-2 py-1.5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs break-words text-muted-foreground">
              {/* A frase ANTES do código cru. `action.error` já é texto de gente
                  nas falhas de envio (desfechoDoEnvio traduz), mas nas falhas da
                  IA ele é o código (`sem_agente_publicado`) — e é para esses que
                  `explicacao` existe. O `??` mantém o erro do webhook externo,
                  que não tem tradução possível e é a única pista real. */}
              {explicacao ?? action.error ?? t("Essa ação não funcionou.")}
            </p>
            {detalheTecnico ? (
              // Subordinado à frase, e não no lugar dela: ver a decisão escrita
              // em `detalheTecnicoDe`.
              <p className="text-[11px] break-words text-muted-foreground">
                {t("Detalhe técnico:")} {detalheTecnico}
              </p>
            ) : null}
          </div>
          {action.type === "call_webhook" ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="shrink-0"
              disabled={resend.isPending}
              onClick={() =>
                resend.mutate(run.id, {
                  onSuccess: () => toast.success(t("Reenviado.")),
                })
              }
            >
              <PaperPlaneTilt /> {t("Reenviar")}
            </Button>
          ) : null}
        </div>
      ) : explicacao ? (
        // Pular e adiar também precisam de razão visível: o ícone sozinho fazia
        // "não fiz nada" parecer "fiz e deu certo, só sem alarde".
        <div className="ml-6 rounded-sm bg-muted px-2 py-1.5">
          <p className="text-xs break-words text-muted-foreground">
            {explicacao}
            {retorno
              ? ` ${esperando ? t("Continua em") : t("Nova tentativa em")} ${retorno}.`
              : null}
          </p>
          {detalheTecnico ? (
            <p className="text-[11px] break-words text-muted-foreground">
              {t("Detalhe técnico:")} {detalheTecnico}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ActivityTab() {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data, isLoading, refetch, isRefetching } = useAutomationRuns();
  const runs = data?.data ?? [];

  return (
    <div className="space-y-4 pt-2">
      <h2 className="sr-only">{t("Atividade")}</h2>
      <div className="flex sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={() => refetch()}
          disabled={isRefetching}
          className="w-full sm:w-auto"
        >
          <ArrowsClockwise className={cn(isRefetching && "animate-spin")} /> {t("Atualizar")}
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[116px] w-full rounded-xl" />
          ))}
        </div>
      ) : runs.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClockCountdown}
            headline="Nada rodou ainda"
            subcopy="Nenhuma automação rodou ainda. Assim que uma regra ligada disparar, o histórico aparece aqui."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {runs.map((run) => (
            // `border-border` sem largura não desenha borda: fica só o nome da
            // classe, que é por onde as specs de tela acham o cartão.
            <Card key={run.id} className="border-border">
              <CardHeader className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="truncate text-[15px] lg:text-sm">
                    {run.automation_rules?.name ?? t("Automação removida")}
                  </CardTitle>
                  <Badge variant={statusBadgeVariant(run.status)} className="whitespace-nowrap">
                    {statusBadgeLabel(run.status, t)}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {relativeCreatedAt(run.created_at, localeDaData)}
                </p>
              </CardHeader>
              <CardContent className="space-y-2">
                {run.actions_result.map((action, idx) => (
                  <ActionLine key={idx} action={action} run={run} />
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
