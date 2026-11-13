/**
 * NAUTILUS: A ENTRADA DO E-MAIL — da INBOX da caixa conectada para a Inbox do CRM.
 *
 * Chamada pela rodada `cron/email-inbound`. Lê só o que chegou DEPOIS da última
 * leitura (`metadata.email.ultimaUid`); na primeira vez, o ponteiro nasce no
 * `uidNext` da conexão, então a caixa antiga não é importada. Cada e-mail vira
 * mensagem recebida na conversa do contato (achado ou criado pelo e-mail) e
 * passa por `pos-entrada`, como qualquer canal. O `Message-ID` é o
 * `external_id`: ler duas vezes o mesmo e-mail não duplica nada.
 *
 * Três coisas do cabeçalho são escritas por quem manda, e nenhuma delas decide
 * sozinha:
 * - o From: só fala pela ficha quando o servidor que recebeu aprovou o domínio
 *   (`provaDoRemetente`); sem prova, o e-mail recebe o tratamento do visitante
 *   do chat do site sem prova de posse (migration 9952, `parada.ts`);
 * - o Date: fica guardado como dado, mas a ordem da conversa é a hora de chegada;
 * - o conteúdo: um e-mail que não consegue entrar não trava a caixa; depois de
 *   `TENTATIVAS_POR_EMAIL` rodadas a leitura passa dele e avisa a equipe.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { simpleParser, type ParsedMail } from "mailparser";

import { audit } from "@/lib/audit";
import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import { marcarConversaComMensagem } from "@/lib/channels/marcar-conversa";
import { encontrarContatoPorEmail } from "@/lib/contacts/conflito-unico";
import { avisoDeEventoMorto, EMAIL_QUE_NAO_ENTROU } from "@/lib/event-log/aviso-de-evento-morto";
import { logger } from "@/lib/logger";
import { ehPedidoDeOptOut } from "@/lib/opt-out/deteccao";

import {
  clienteImap,
  fraseDaRecusaDosServidores,
  mensagemDoErro,
  motivoDaRecusaDosServidores,
  type CaixaConectada,
} from "./caixa";
import { emailParadoEm, pararEmailDaConversa } from "./parada";

export const CANAL_DO_EMAIL = "email";
/** E-mails por caixa por rodada: o resto fica para o minuto seguinte. */
const POR_RODADA = 20;
const TAMANHO_MAXIMO_DO_CORPO = 8000;
/**
 * Quantas rodadas um e-mail que falha ao entrar segura o ponteiro. Na última ele
 * é pulado, fica registrado na caixa (`ultimaPulada`) e abre aviso na Central.
 */
export const TENTATIVAS_POR_EMAIL = 3;

/** O Postgres recusa U+0000 em texto e em jsonb: sai antes de gravar. */
function semNulo(texto: string): string {
  return texto.replace(/\u0000/g, "");
}

/**
 * O texto novo de uma resposta, sem o histórico citado. Corta na primeira linha
 * que abre a citação ("Em ... escreveu:", "On ... wrote:", "-----Original
 * Message-----", "De: ...") e tira as linhas começadas por ">".
 */
export function textoNovoDoEmail(texto: string): string {
  const linhas = texto.replace(/\r\n/g, "\n").split("\n");
  const saida: string[] = [];
  for (const linha of linhas) {
    const l = linha.trim();
    if (/^(em|on)\s.+(escreveu|wrote)\s*:\s*$/i.test(l)) break;
    if (/^-{2,}\s*(original message|mensagem original)\s*-{2,}$/i.test(l)) break;
    if (/^(de|from):\s.+@/i.test(l) && saida.length > 0) break;
    if (l.startsWith(">")) continue;
    saida.push(linha);
  }
  return saida.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, TAMANHO_MAXIMO_DO_CORPO);
}

/**
 * E-mail que nenhuma pessoa escreveu não é conversa: não abre negócio nem acorda
 * a IA. Pula três famílias:
 * - resposta automática ("estou de férias"): `Auto-Submitted`, `Precedence`, `X-Autoreply`;
 * - newsletter e lista: `List-Unsubscribe`, `List-Id`, `List-Post`;
 * - disparo por plataforma (alerta de sistema, aviso de cobrança, notificação):
 *   os cabeçalhos que SES/Resend, SendGrid, Mailgun e Mailchimp carimbam, e o
 *   remetente "não responda".
 * Gmail, Outlook e Workspace de gente não põem nenhum desses.
 */
const CABECALHOS_DE_LISTA = ["list-unsubscribe", "list-id", "list-post"];
const CABECALHOS_DE_DISPARO = ["feedback-id", "x-ses-outgoing", "x-sg-eid", "x-mailgun-sid", "x-mc-user", "x-campaign", "x-csa-complaints"];
const REMETENTE_AUTOMATICO =
  /^(no-?reply|do-?not-?reply|nao-?responda|mailer-daemon|postmaster|bounces?|notifica(coes|cao|tions?)|alertas?)([+._-]|$)/i;

export function ehEmailAutomatico(m: Pick<ParsedMail, "headers">, remetente?: string | null): boolean {
  const auto = String(m.headers.get("auto-submitted") ?? "").toLowerCase();
  if (auto && auto !== "no") return true;
  const precedencia = String(m.headers.get("precedence") ?? "").toLowerCase();
  if (["bulk", "junk", "list", "auto_reply"].includes(precedencia) || m.headers.has("x-autoreply")) return true;
  if ([...CABECALHOS_DE_LISTA, ...CABECALHOS_DE_DISPARO].some((c) => m.headers.has(c))) return true;
  return REMETENTE_AUTOMATICO.test((remetente ?? "").split("@")[0] ?? "");
}

/**
 * O que o servidor que RECEBEU o e-mail diz sobre o domínio do remetente.
 *
 * O From é escrito por quem manda. Quem confere o domínio é o servidor de
 * entrada da caixa, que carimba o resultado em `Authentication-Results` no topo
 * do cabeçalho (RFC 8601): cabeçalhos novos entram por cima, então o primeiro é
 * o dele, e um `Authentication-Results` que o remetente tenha escrito fica abaixo.
 *
 * Há prova quando um dos três passou ALINHADO ao domínio do From: DMARC pass;
 * DKIM pass com `header.d` (ou `header.i`) do mesmo domínio; SPF pass com
 * `smtp.mailfrom` do mesmo domínio. Um pass de outro domínio só prova que o
 * remetente controla aquele outro domínio. Sem o cabeçalho, não há prova.
 */
export interface ProvaDoRemetente {
  prova: boolean;
  spf: string | null;
  dkim: string | null;
  dmarc: string | null;
}

function dominioDe(valor: string | undefined): string | null {
  if (!valor) return null;
  const v = valor.trim().toLowerCase().replace(/^<|>$/g, "");
  const d = v.includes("@") ? v.slice(v.lastIndexOf("@") + 1) : v;
  return d.length > 0 ? d.replace(/\.$/, "") : null;
}

/** Alinhamento relaxado: o mesmo domínio, ou um é subdomínio do outro. */
function alinhado(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export function provaDoRemetente(
  m: Pick<ParsedMail, "headerLines">,
  remetente: string,
): ProvaDoRemetente {
  const r: ProvaDoRemetente = { prova: false, spf: null, dkim: null, dmarc: null };
  const linha = (m.headerLines ?? []).find((h) => h.key === "authentication-results")?.line;
  const dominioDoFrom = dominioDe(remetente);
  if (!linha || !dominioDoFrom) return r;
  let valor = linha.replace(/^[^:]*:/, "").replace(/\r?\n[ \t]+/g, " ");
  // Comentários entre parênteses não são resultado (podem citar outro domínio).
  for (let i = 0; i < 5 && /\([^()]*\)/.test(valor); i++) valor = valor.replace(/\([^()]*\)/g, " ");
  // O primeiro trecho costuma ser o nome do servidor (`mx.provedor.com`), mas há
  // servidor que começa direto no resultado (`spf=pass ...`): todo trecho que não
  // é resultado de um dos três métodos é ignorado.
  for (const trecho of valor.split(";")) {
    const metodo = /^\s*(spf|dkim|dmarc)\s*=\s*([a-z]+)/i.exec(trecho);
    if (!metodo) continue;
    const nome = metodo[1]!.toLowerCase() as "spf" | "dkim" | "dmarc";
    const resultado = metodo[2]!.toLowerCase();
    const props = new Map<string, string>();
    for (const p of trecho.matchAll(/([a-z]+\.[a-z-]+)\s*=\s*("[^"]*"|[^\s;]+)/gi)) {
      props.set(p[1]!.toLowerCase(), p[2]!.replace(/^"|"$/g, ""));
    }
    // O primeiro resultado de cada método é o que fica registrado; um pass
    // alinhado em qualquer um deles basta para a prova.
    if (r[nome] === null || resultado === "pass") r[nome] = resultado;
    if (resultado !== "pass") continue;
    const dominioDoMetodo =
      nome === "dmarc"
        ? (dominioDe(props.get("header.from")) ?? dominioDoFrom)
        : nome === "dkim"
          ? (dominioDe(props.get("header.d")) ?? dominioDe(props.get("header.i")))
          : dominioDe(props.get("smtp.mailfrom"));
    if (alinhado(dominioDoMetodo, dominioDoFrom)) r.prova = true;
  }
  return r;
}

export interface ResultadoDaLeitura {
  lidos: number;
  pulados: number;
  erro: string | null;
}

/**
 * Prazo de uma caixa numa rodada. O cliente IMAP só tem prazo de INATIVIDADE
 * (`socketTimeout`), que recomeça a cada byte: um servidor lento, ou que manda
 * pouco de cada vez, seguraria a leitura por quanto tempo quisesse. Passado este
 * prazo a conexão é fechada, o que já entrou fica gravado (o ponteiro anda até
 * o último e-mail lido) e o resto fica para a próxima rodada.
 */
export const PRAZO_POR_CAIXA_MS = 20_000;

export interface OpcoesDaLeitura {
  /** Prazo desta caixa nesta rodada. A rodada passa o que sobra do prazo dela. */
  prazoMs?: number;
}

export async function lerCaixa(
  admin: SupabaseClient,
  caixa: CaixaConectada,
  opcoes: OpcoesDaLeitura = {},
): Promise<ResultadoDaLeitura> {
  const r: ResultadoDaLeitura = { lidos: 0, pulados: 0, erro: null };
  const imap = clienteImap(caixa.config, caixa.senha);
  const prazoMs = opcoes.prazoMs ?? PRAZO_POR_CAIXA_MS;
  let estourou = false;
  const relogio = setTimeout(() => {
    estourou = true;
    // Fechar a conexão faz o comando em andamento (conexão, trava da caixa ou
    // busca) desistir, e a leitura cai no catch abaixo.
    try {
      imap.close();
    } catch {
      // Já fechada: nada a fazer.
    }
  }, prazoMs);
  let ultima = caixa.config.ultimaUid;
  let validade = caixa.config.uidValidity;
  let falhaPendente = caixa.config.falhaPendente ?? null;
  let ultimaPulada = caixa.config.ultimaPulada ?? null;
  let recusa: string | null = null;
  try {
    // A configuração mora no banco e o nome do servidor pode ter passado a
    // resolver para dentro depois de salvo: a régua roda antes de toda conexão.
    recusa = await motivoDaRecusaDosServidores(caixa.config);
    if (recusa) throw new Error(recusa);
    await imap.connect();
    const trava = await imap.getMailboxLock("INBOX", { readOnly: true });
    try {
      const mb = imap.mailbox;
      const uidNext = mb ? Number(mb.uidNext) : 0;
      const uidValidity = mb ? String(mb.uidValidity) : "";
      // Caixa recriada (UIDVALIDITY mudou) ou ponteiro ainda não gravado: começa
      // do que chegar a partir de agora, sem reimportar a caixa.
      if (ultima === undefined || validade !== uidValidity) {
        ultima = uidNext - 1;
        validade = uidValidity;
        falhaPendente = null;
      } else if (uidNext - 1 > ultima) {
        const fim = Math.min(uidNext - 1, ultima + POR_RODADA);
        let parouNumaFalha = false;
        for await (const msg of imap.fetch(`${ultima + 1}:${fim}`, { uid: true, source: true }, { uid: true })) {
          // O prazo estourou entre um e-mail e outro: o que já entrou fica, e o
          // ponteiro não passa do último lido.
          if (estourou) throw new Error("prazo_da_caixa");
          if (!msg.source || msg.uid <= ultima) continue;
          // Um e-mail que não consegue entrar não trava a caixa: cada um tem o
          // próprio catch, e o ponteiro só espera por ele `TENTATIVAS_POR_EMAIL`
          // rodadas. Antes, a exceção subia para o catch da conexão, o ponteiro
          // ficava parado nele para sempre e nenhum e-mail seguinte entrava.
          try {
            const parsed = await simpleParser(msg.source);
            const entrou = await receberEmail(admin, caixa, parsed, { uid: msg.uid, uidValidity: validade });
            if (entrou) r.lidos++;
            else r.pulados++;
            if (falhaPendente?.uid === msg.uid) falhaPendente = null;
          } catch (err) {
            const erro = mensagemDoErro(err).slice(0, 300);
            const tentativas = (falhaPendente?.uid === msg.uid ? falhaPendente.tentativas : 0) + 1;
            if (tentativas < TENTATIVAS_POR_EMAIL) {
              falhaPendente = { uid: msg.uid, tentativas, erro };
              parouNumaFalha = true;
              break;
            }
            falhaPendente = null;
            ultimaPulada = { uid: msg.uid, erro, em: new Date().toISOString() };
            r.pulados++;
            await avisarEmailQueNaoEntrou(admin, caixa, tentativas, erro);
          }
          ultima = Math.max(ultima, msg.uid);
        }
        if (!parouNumaFalha) ultima = Math.max(ultima, fim);
      }
    } finally {
      trava.release();
    }
    await imap.logout();
  } catch (err) {
    imap.close();
    if (recusa) {
      logger.warn("[email] servidor da caixa recusado pela régua de destino; a leitura não conectou", {
        organization_id: caixa.organizationId,
        channel_session_id: caixa.id,
        motivo: recusa,
      });
    }
    r.erro = recusa
      ? fraseDaRecusaDosServidores(recusa)
      : estourou
        ? `a leitura passou do prazo de ${Math.round(prazoMs / 1000)} s; o que faltou entra na próxima rodada`
        : mensagemDoErro(err);
  } finally {
    clearTimeout(relogio);
  }
  // SÓ O PONTEIRO DA LEITURA (migration 9973). A leitura pode levar até o prazo
  // da caixa, e nesse meio outra escrita pode ter mexido no canal: o portão da
  // IA, a pausa, a reconexão, o arquivamento. Regravar `metadata` inteiro com a
  // foto do começo desfazia tudo isso. A função mescla em `metadata.email` só
  // estas chaves, e não grava nada se a caixa foi arquivada ou reconectada.
  const { data: gravou, error: erroDoPonteiro } = await admin.rpc("fn_email_gravar_leitura", {
    p_org: caixa.organizationId,
    p_canal: caixa.id,
    p_senha_lida: caixa.senhaCifrada,
    p_imap_host: caixa.config.imapHost,
    p_usuario: caixa.config.usuario,
    p_ponteiro: {
      ...(ultima !== undefined ? { ultimaUid: ultima } : {}),
      ...(validade ? { uidValidity: validade } : {}),
      ultimaLeitura: new Date().toISOString(),
      erro: r.erro,
      falhaPendente,
      ultimaPulada,
    },
  });
  if (erroDoPonteiro) {
    logger.error("[email] não consegui gravar o ponteiro da leitura; a próxima rodada relê a partir do anterior", {
      organization_id: caixa.organizationId,
      channel_session_id: caixa.id,
      error: erroDoPonteiro.message,
    });
  } else if (gravou === false) {
    logger.info("[email] a caixa mudou durante a leitura (arquivada ou reconectada); o ponteiro desta rodada ficou de fora", {
      organization_id: caixa.organizationId,
      channel_session_id: caixa.id,
    });
  }
  return r;
}

/**
 * O e-mail pulado depois de todas as tentativas vira aviso na Central: ele
 * continua na caixa, mas não no CRM. Um aviso aberto por empresa (índice único
 * da 0491 por título); falha aqui só vira log, a leitura segue.
 */
async function avisarEmailQueNaoEntrou(
  admin: SupabaseClient,
  caixa: CaixaConectada,
  tentativas: number,
  motivo: string,
): Promise<void> {
  try {
    const { title, body } = avisoDeEventoMorto({
      eventType: "email.inbound",
      tentativas,
      motivo,
      efeito: EMAIL_QUE_NAO_ENTROU,
    });
    const { error } = await admin.from("agent_inbox_items").insert({
      organization_id: caixa.organizationId,
      kind: "event_dead",
      severity: "critical",
      title,
      body,
    });
    if (error && error.code !== "23505") throw new Error(error.message);
  } catch (err) {
    logger.error("[email] aviso do e-mail pulado não entrou na Central", {
      organization_id: caixa.organizationId,
      channel_session_id: caixa.id,
      detail: mensagemDoErro(err).slice(0, 200),
    });
  }
}

/** Onde o e-mail estava na caixa: dá um id estável ao e-mail sem Message-ID. */
export interface PosicaoNaCaixa {
  uid: number;
  uidValidity: string | undefined;
}

/** Um e-mail para dentro do CRM. `false` = pulado (próprio, sem remetente, automático, de lista ou repetido). */
export async function receberEmail(
  admin: SupabaseClient,
  caixa: CaixaConectada,
  m: ParsedMail,
  posicao?: PosicaoNaCaixa,
): Promise<boolean> {
  const remetente = m.from?.value?.[0];
  const email = remetente?.address?.trim().toLowerCase();
  if (!email || email === caixa.endereco.toLowerCase()) return false;
  if (ehEmailAutomatico(m, email)) return false;
  const org = caixa.organizationId;
  const messageId = semNulo((m.messageId ?? "").trim()).slice(0, 500);
  const assunto = semNulo((m.subject ?? "").trim()).slice(0, 300);
  const corpo = semNulo(textoNovoDoEmail(m.text ?? "")) || assunto;
  if (!corpo) return false;
  const nome = semNulo(remetente?.name?.trim() ?? "") || null;
  const prova = provaDoRemetente(m, email);

  let contactId = (await encontrarContatoPorEmail(admin, org, email))?.id ?? null;
  if (!contactId) {
    const { data, error } = await admin
      .from("contacts")
      .insert({ organization_id: org, email, name: nome, source: CANAL_DO_EMAIL })
      .select("id")
      .single();
    if (error?.code === "23505") contactId = (await encontrarContatoPorEmail(admin, org, email))?.id ?? null;
    else if (!error && data) contactId = (data as { id: string }).id;
  }
  if (!contactId) return false;

  const { data: conversa, error: erroDaConversa } = await admin.rpc("fn_upsert_wa_conversation" as never, {
    p_org: org,
    p_contact: contactId,
    p_session: caixa.id,
  } as never);
  if (erroDaConversa || !conversa) return false;
  const conversationId = String(conversa);
  // A função nasce a conversa como `whatsapp`; aqui ela vira `email`, e o
  // endereço do cliente fica como o fio da conversa (é para onde a resposta vai).
  await admin
    .from("conversations")
    .update({ channel: CANAL_DO_EMAIL, provider_conversation_id: email })
    .eq("organization_id", org)
    .eq("id", conversationId);

  // A ordem da conversa é a hora em que o e-mail CHEGOU aqui. O Date do
  // cabeçalho é escrito por quem manda: uma data no futuro deixaria esta
  // mensagem como a última da conversa até a data passar, e o dreno da IA
  // descartaria as mensagens de verdade que viessem depois.
  const chegouEm = new Date().toISOString();
  const dataDoCabecalho = m.date && !Number.isNaN(m.date.getTime()) ? m.date.toISOString() : null;
  const reserva = posicao
    ? `${caixa.id}:${posicao.uidValidity ?? ""}:${posicao.uid}`
    : `${email}:${dataDoCabecalho ?? chegouEm}`;
  const { data: msg, error } = await admin
    .from("messages")
    .insert({
      organization_id: org,
      conversation_id: conversationId,
      contact_id: contactId,
      channel_session_id: caixa.id,
      external_id: `email:${messageId || reserva}`,
      direction: "inbound",
      sent_via: "external_device",
      status: "delivered",
      type: "text",
      body: corpo,
      sent_at: chegouEm,
      metadata: {
        email: {
          assunto,
          message_id: messageId || null,
          data_do_cabecalho: dataDoCabecalho,
          references: (Array.isArray(m.references) ? m.references : m.references ? [m.references] : []).map(semNulo),
          autenticacao: { spf: prova.spf, dkim: prova.dkim, dmarc: prova.dmarc },
          // Lido por `getLeadContext`: o turno da IA atende sem a ficha.
          ...(prova.prova ? {} : { sem_prova: true }),
        },
      },
    })
    .select("id")
    .single();
  if (error?.code === "23505") return false;
  if (error || !msg) throw new Error(`email_inbound_insert_failed: ${error?.message ?? "sem id"}`);
  const messageRowId = (msg as { id: string }).id;

  await marcarConversaComMensagem(admin, {
    organizationId: org,
    conversationId,
    direction: "inbound",
    preview: (assunto ? `${assunto}: ${corpo}` : corpo).slice(0, 140),
    at: chegouEm,
    canal: CANAL_DO_EMAIL,
  });

  // E-mail parado nesta conversa: a mensagem fica gravada (a equipe vê) e nada
  // nasce dela até alguém que gerencia reabrir. Se a leitura falhar, os efeitos
  // seguem: o envio confere a parada de novo e recusa na dúvida.
  const parado = await emailParadoEm(admin, org, conversationId).catch(() => null);
  if (parado) return true;
  // Sem prova de domínio, o pedido de parar não fala pela ficha: para só o
  // e-mail desta conversa, no lugar do opt-out que `aplicarEfeitosPosEntrada`
  // gravaria (bloqueio da ficha, negócios perdidos, demandas encerradas).
  if (!prova.prova && ehPedidoDeOptOut(corpo)) {
    await pararEmailDaConversa(admin, org, conversationId);
    logger.info("[email] pedido de parar de remetente sem prova de domínio: só o e-mail da conversa parou", {
      organization_id: org,
      conversation_id: conversationId,
    });
    await audit({
      action: "email_channel.sender_stopped",
      organizationId: org,
      resourceType: "conversation",
      resourceId: conversationId,
      metadata: { reason: "stop_keyword", contact_id: contactId, escopo: "email_da_conversa" },
    });
    return true;
  }
  await aplicarEfeitosPosEntrada(admin as Parameters<typeof aplicarEfeitosPosEntrada>[0], {
    organizationId: org,
    contactId,
    conversationId,
    messageId: messageRowId,
    channelSessionId: caixa.id,
    texto: corpo,
    nomeDoContato: nome,
    origem: CANAL_DO_EMAIL,
    canal: CANAL_DO_EMAIL,
  });
  return true;
}
