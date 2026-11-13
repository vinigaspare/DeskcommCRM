/**
 * Copiar a empresa modelo da agência para a empresa nova do cliente
 * (Nautilus 6.10).
 *
 * Copia: funis e etapas, grupos e respostas rápidas da empresa, tipos de
 * agenda, agentes (rascunho, desligados), automações (pausadas), etiquetas e
 * macros. Os ids que apontam para essas peças são trocados pelos da empresa
 * nova antes de gravar.
 *
 * Fica de fora o que é da empresa de origem e não faz sentido do outro lado:
 * WhatsApp e canais, credencial de IA, base de conhecimento (decisão do
 * Vinicius em 03/11/2026), destino e segredo das ações de webhook,
 * responsável de agenda, calendário de destino,
 * mídia guardada no armazenamento da origem, respostas pessoais e dado de
 * cliente (contatos, conversas, negócios).
 *
 * As funções `preparar*` são puras e testadas sem banco. `copiarModelo` é a
 * única que lê e grava, sempre com `organization_id` no filtro e no insert:
 * o cliente é o de serviço, e a RLS não está olhando.
 */
import { randomUUID } from "node:crypto";

import { pickSourceVersion, versionPayloadFrom } from "@/lib/ai/agents/duplicate";
import type { createAdminClient } from "@/lib/supabase/admin";
import { gravarSettingsDaOrganizacao } from "@/lib/organizacoes/settings";

type Linha = Record<string, unknown>;
export type MapaDeIds = ReadonlyMap<string, string>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Troca, em qualquer profundidade, toda string que é um id da origem pelo id novo. */
export function trocarIds<T>(valor: T, mapa: MapaDeIds): T {
  if (typeof valor === "string") return (mapa.get(valor) ?? valor) as T;
  if (Array.isArray(valor)) return valor.map((v) => trocarIds(v, mapa)) as T;
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, trocarIds(v, mapa)])) as T;
  }
  return valor;
}

/**
 * Ids que sobraram sem par depois da troca: apontam para algo da origem que
 * não foi copiado (pessoa, número, modelo de mensagem). A automação que tem um
 * deles precisa de revisão antes de ligar.
 */
export function idsSemPar(valor: unknown, mapa: MapaDeIds, novos: ReadonlySet<string>): string[] {
  const achados = new Set<string>();
  const andar = (v: unknown) => {
    if (typeof v === "string") {
      if (UUID.test(v) && !novos.has(v) && !mapa.has(v)) achados.add(v);
    } else if (Array.isArray(v)) v.forEach(andar);
    else if (v && typeof v === "object") Object.values(v).forEach(andar);
  };
  andar(valor);
  return [...achados];
}

/** Lista de ids trocada, sem os que não têm par (ficariam apontando para a origem). */
function soOsQueTemPar(ids: unknown, mapa: MapaDeIds): string[] {
  return (Array.isArray(ids) ? ids : []).flatMap((id) =>
    typeof id === "string" && mapa.has(id) ? [mapa.get(id) as string] : [],
  );
}

/** Ferramentas: nome de ferramenta embutida passa; id de ferramenta da origem só se tiver par. */
function ferramentas(ids: unknown, mapa: MapaDeIds): string[] {
  return (Array.isArray(ids) ? ids : []).flatMap((id) => {
    if (typeof id !== "string") return [];
    if (!UUID.test(id)) return [id];
    return mapa.has(id) ? [mapa.get(id) as string] : [];
  });
}

export function prepararFunil(src: Linha, novoId: string, destino: string, mapa: MapaDeIds): Linha {
  return {
    id: novoId,
    organization_id: destino,
    name: src.name,
    slug: src.slug,
    description: src.description ?? null,
    is_default: src.is_default ?? false,
    position: src.position,
    vocabulary: trocarIds(src.vocabulary, mapa),
    settings: trocarIds(src.settings, mapa),
    is_client_pipeline: src.is_client_pipeline ?? false,
  };
}

export function prepararEtapa(src: Linha, novoId: string, destino: string, mapa: MapaDeIds): Linha {
  return {
    id: novoId,
    organization_id: destino,
    pipeline_id: mapa.get(String(src.pipeline_id)),
    name: src.name,
    slug: src.slug,
    description: src.description ?? null,
    position: src.position,
    color: src.color ?? null,
    is_won: src.is_won ?? false,
    is_lost: src.is_lost ?? false,
    expected_duration_hours: src.expected_duration_hours ?? null,
    requires_human: src.requires_human ?? false,
    agent_stage_hint: src.agent_stage_hint ?? null,
    win_probability: src.win_probability ?? null,
    avisar_na_central: src.avisar_na_central ?? false,
  };
}

/** Resposta rápida da empresa. A mídia mora no armazenamento da origem e fica de fora. */
export function prepararResposta(src: Linha, destino: string, autor: string, mapa: MapaDeIds): Linha {
  return {
    organization_id: destino,
    owner_user_id: null,
    title: src.title,
    body: src.body,
    shortcut: src.shortcut ?? null,
    ordem: src.ordem ?? 0,
    midias: [],
    mostrar_na_barra: src.mostrar_na_barra ?? true,
    grupo_id: src.grupo_id ? (mapa.get(String(src.grupo_id)) ?? null) : null,
    created_by_user_id: autor,
  };
}

/** Tipo de agenda sem responsável, sem número de lembrete e sem calendário de destino. */
export function prepararTipoDeAgenda(src: Linha, destino: string): Linha {
  const fora = new Set([
    "id",
    "organization_id",
    "created_at",
    "updated_at",
    "default_owner_user_id",
    "reminder_channel_session_id",
    "destination_calendar_id",
    "service_publication_mode",
    "service_revision",
  ]);
  return {
    ...Object.fromEntries(Object.entries(src).filter(([k]) => !fora.has(k))),
    organization_id: destino,
    default_owner_user_id: null,
    reminder_channel_session_id: null,
    destination_calendar_id: null,
    service_publication_mode: "none",
  };
}

/** O agente nasce desligado e sem versão publicada. */
export function prepararAgente(src: Linha, novoId: string, destino: string, autor: string, mapa: MapaDeIds): Linha {
  return {
    id: novoId,
    organization_id: destino,
    name: src.name,
    description: src.description ?? null,
    is_active: false,
    is_default: src.is_default ?? false,
    model: src.model,
    system_prompt: src.system_prompt,
    config: trocarIds(src.config, mapa),
    guardrails: trocarIds(src.guardrails, mapa),
    kind: src.kind,
    priority: src.priority ?? 0,
    channel: src.channel ?? "whatsapp",
    operation_mode: src.operation_mode ?? "automatic",
    created_by: autor,
  };
}

/**
 * A versão vira rascunho v1, sem credencial, sem número, sem base de
 * conhecimento e com o acompanhamento desligado (ele aponta para fluxos da
 * origem). Funis trocados; ferramenta da origem sem par sai. Isto são só os
 * AJUSTES por cima de `versionPayloadFrom`: o insert espalha os dois, e é
 * assim que a cerca das colunas da versão confere que nenhuma ficou de fora.
 */
export function ajustesDaVersaoDoAgente(
  src: Linha,
  agenteNovo: string,
  destino: string,
  autor: string,
  mapa: MapaDeIds,
): Linha {
  const acompanhamento = (src.followup && typeof src.followup === "object" ? src.followup : {}) as Linha;
  return {
    organization_id: destino,
    agent_id: agenteNovo,
    version_number: 1,
    status: "draft",
    created_by: autor,
    credential_id: null,
    channel_session_id: null,
    knowledge_source_ids: [],
    pipeline_ids: soOsQueTemPar(src.pipeline_ids, mapa),
    tool_ids: ferramentas(src.tool_ids, mapa),
    operator_tool_ids: ferramentas(src.operator_tool_ids, mapa),
    trigger_config: trocarIds(src.trigger_config, mapa),
    followup: { ...acompanhamento, enabled: false },
  };
}

/** A linha inteira da versão nova, como o insert grava. */
export function prepararVersaoDoAgente(src: Linha, agenteNovo: string, destino: string, autor: string, mapa: MapaDeIds): Linha {
  return { ...versionPayloadFrom(src), ...ajustesDaVersaoDoAgente(src, agenteNovo, destino, autor, mapa) };
}

/** Campos da ação de webhook que são da empresa de origem: o destino e o segredo. */
const CAMPOS_DO_DESTINO_DO_WEBHOOK = ["url", "secret", "secret_enc"] as const;

function ehAcaoDeWebhook(v: unknown): v is { type: "call_webhook"; config?: unknown } {
  return !!v && typeof v === "object" && (v as Linha).type === "call_webhook";
}

/**
 * Tira, em qualquer profundidade (dentro de `ai_decide` e dos caminhos do
 * "se" inclusive), o destino e o segredo das ações de webhook. O endereço que
 * recebe as entregas e o segredo que as assina são da empresa de origem; a
 * ação fica na regra copiada sem destino, para a empresa nova configurar o
 * dela antes de ligar.
 */
export function semDestinoDeWebhook<T>(valor: T): T {
  if (Array.isArray(valor)) return valor.map((v) => semDestinoDeWebhook(v)) as T;
  if (valor && typeof valor === "object") {
    const copia = Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, semDestinoDeWebhook(v)])) as Linha;
    if (ehAcaoDeWebhook(copia) && copia.config && typeof copia.config === "object") {
      const config = { ...(copia.config as Linha) };
      for (const campo of CAMPOS_DO_DESTINO_DO_WEBHOOK) delete config[campo];
      copia.config = config;
    }
    return copia as T;
  }
  return valor;
}

/** A regra tem alguma ação de webhook, em qualquer profundidade. */
export function temAcaoDeWebhook(valor: unknown): boolean {
  if (Array.isArray(valor)) return valor.some(temAcaoDeWebhook);
  if (valor && typeof valor === "object") {
    return ehAcaoDeWebhook(valor) || Object.values(valor).some(temAcaoDeWebhook);
  }
  return false;
}

/** A automação nasce pausada, com os ids trocados e o webhook sem destino. */
export function prepararAutomacao(src: Linha, destino: string, autor: string, mapa: MapaDeIds): Linha {
  return {
    organization_id: destino,
    name: src.name,
    trigger_event: src.trigger_event,
    conditions: trocarIds(src.conditions ?? [], mapa),
    actions: semDestinoDeWebhook(trocarIds(src.actions ?? [], mapa)),
    trigger_config: trocarIds(src.trigger_config ?? {}, mapa),
    is_active: false,
    created_by_user_id: autor,
  };
}

/**
 * Macro: o passo "transferir" aponta para uma pessoa da origem e sai; a macro
 * que fica sem passo nenhum sai junto (o esquema exige ao menos um). Cada
 * macro ganha id novo.
 */
export function prepararMacros(macros: unknown, mapa: MapaDeIds, novoId: () => string = randomUUID): Linha[] {
  if (!Array.isArray(macros)) return [];
  return macros.flatMap((m) => {
    if (!m || typeof m !== "object") return [];
    const macro = m as Linha;
    const passos = (Array.isArray(macro.passos) ? macro.passos : []).filter(
      (p) => !(p && typeof p === "object" && (p as Linha).tipo === "transferir"),
    );
    if (!passos.length) return [];
    return [{ ...macro, id: novoId(), passos: trocarIds(passos, mapa) }];
  });
}

/** As chaves de `organizations.settings` que viajam: etiquetas e macros. */
export function prepararConfiguracao(origem: Linha | null, destinoAtual: Linha | null, mapa: MapaDeIds): Linha {
  const copiadas: Linha = {};
  if (origem?.canonical_conversation_tags !== undefined) copiadas.canonical_conversation_tags = origem.canonical_conversation_tags;
  if (origem?.macros !== undefined) copiadas.macros = prepararMacros(origem.macros, mapa);
  return { ...(destinoAtual ?? {}), ...copiadas };
}

export interface ResumoDaCopia {
  funis: number;
  etapas: number;
  gruposDeRespostas: number;
  respostas: number;
  respostasSemMidia: number;
  tiposDeAgenda: number;
  agentes: number;
  automacoes: number;
  automacoesParaRevisar: string[];
  etiquetas: number;
  macros: number;
}

async function ler(consulta: PromiseLike<{ data: unknown; error: { message: string } | null }>, oQue: string): Promise<Linha[]> {
  const { data, error } = await consulta;
  if (error) throw new Error(`leitura de ${oQue} falhou: ${error.message}`);
  return (data ?? []) as Linha[];
}

async function gravar(consulta: PromiseLike<{ error: { message: string } | null }>, oQue: string): Promise<void> {
  const { error } = await consulta;
  if (error) throw new Error(`gravação de ${oQue} falhou: ${error.message}`);
}

/**
 * Lê o modelo e grava na empresa nova. Lança na primeira falha: quem chama
 * apaga a empresa nova, e tudo o que foi gravado cai junto em cascata.
 */
export async function copiarModelo(
  admin: ReturnType<typeof createAdminClient>,
  entrada: { origem: string; destino: string; autor: string },
): Promise<ResumoDaCopia> {
  const { origem, destino, autor } = entrada;

  const [funis, etapas, grupos, respostas, tipos, agentes, automacoes, orgs] = await Promise.all([
    ler(admin.from("crm_pipelines").select("*").eq("organization_id", origem).eq("is_archived", false), "funis"),
    ler(admin.from("crm_stages").select("*").eq("organization_id", origem).eq("is_archived", false), "etapas"),
    ler(admin.from("message_template_groups").select("*").eq("organization_id", origem), "grupos de respostas"),
    ler(admin.from("message_templates").select("*").eq("organization_id", origem).is("owner_user_id", null), "respostas"),
    ler(admin.from("calendar_event_types").select("*").eq("organization_id", origem), "tipos de agenda"),
    ler(admin.from("ai_agents").select("*").eq("organization_id", origem).is("archived_at", null), "agentes"),
    ler(admin.from("automation_rules").select("*").eq("organization_id", origem), "automações"),
    ler(admin.from("organizations").select("id, settings").in("id", [origem, destino]), "configurações"),
  ]);

  // Todos os ids novos nascem antes de gravar, para cada linha já sair com os
  // ids trocados, inclusive os que apontam para peças gravadas depois dela.
  const mapa = new Map<string, string>();
  for (const l of [...funis, ...grupos, ...agentes]) mapa.set(String(l.id), randomUUID());
  const funisCopiados = new Set(funis.map((f) => String(f.id)));
  const etapasDosFunis = etapas.filter((e) => funisCopiados.has(String(e.pipeline_id)));
  for (const e of etapasDosFunis) mapa.set(String(e.id), randomUUID());
  const novos = new Set(mapa.values());

  if (funis.length) {
    // A empresa nova nasce com o funil padrão (gatilho do banco). Com funis no
    // modelo, ele sai antes, para a empresa não abrir com um funil a mais.
    await gravar(admin.from("crm_pipelines").delete().eq("organization_id", destino), "funil padrão");
    await gravar(
      admin.from("crm_pipelines").insert(funis.map((f) => prepararFunil(f, mapa.get(String(f.id))!, destino, mapa))),
      "funis",
    );
    if (etapasDosFunis.length)
      await gravar(
        admin.from("crm_stages").insert(etapasDosFunis.map((e) => prepararEtapa(e, mapa.get(String(e.id))!, destino, mapa))),
        "etapas",
      );
  }

  if (grupos.length)
    await gravar(
      admin.from("message_template_groups").insert(
        grupos.map((g) => ({ id: mapa.get(String(g.id)), organization_id: destino, name: g.name, ordem: g.ordem ?? 0 })),
      ),
      "grupos de respostas",
    );
  if (respostas.length)
    await gravar(
      admin.from("message_templates").insert(respostas.map((r) => prepararResposta(r, destino, autor, mapa))),
      "respostas",
    );

  if (tipos.length) {
    // Mesma razão do funil: a empresa nova nasce com três tipos de agenda de
    // fábrica (consulta, reunião, atendimento), e os do modelo costumam usar os
    // mesmos endereços, que o banco não aceita repetidos na empresa.
    await gravar(admin.from("calendar_event_types").delete().eq("organization_id", destino), "tipos de agenda de fábrica");
    await gravar(admin.from("calendar_event_types").insert(tipos.map((t) => prepararTipoDeAgenda(t, destino))), "tipos de agenda");
  }

  for (const a of agentes) {
    const novoId = mapa.get(String(a.id))!;
    await gravar(admin.from("ai_agents").insert(prepararAgente(a, novoId, destino, autor, mapa)), "agente");
    const versao = await pickSourceVersion(admin, origem, String(a.id));
    if (versao)
      await gravar(
        admin.from("ai_agent_versions").insert({
          ...versionPayloadFrom(versao),
          ...ajustesDaVersaoDoAgente(versao, novoId, destino, autor, mapa),
        }),
        "versão do agente",
      );
  }

  const automacoesParaRevisar: string[] = [];
  if (automacoes.length) {
    const preparadas = automacoes.map((r) => prepararAutomacao(r, destino, autor, mapa));
    preparadas.forEach((p) => {
      // A ação de webhook chega sem destino: a regra precisa do endereço da
      // empresa nova antes de ligar.
      if (idsSemPar([p.conditions, p.actions, p.trigger_config], mapa, novos).length || temAcaoDeWebhook(p.actions))
        automacoesParaRevisar.push(String(p.name));
    });
    await gravar(admin.from("automation_rules").insert(preparadas), "automações");
  }

  const configOrigem = (orgs.find((o) => o.id === origem)?.settings ?? null) as Linha | null;
  const configDestino = (orgs.find((o) => o.id === destino)?.settings ?? null) as Linha | null;
  const config = prepararConfiguracao(configOrigem, configDestino, mapa);
  // Só as chaves que viajam (etiquetas e macros), por mescla atômica.
  await gravar(gravarSettingsDaOrganizacao(admin, destino, configDestino, config), "etiquetas e macros");

  const contar = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  return {
    funis: funis.length,
    etapas: etapasDosFunis.length,
    gruposDeRespostas: grupos.length,
    respostas: respostas.length,
    respostasSemMidia: respostas.filter((r) => contar(r.midias) > 0).length,
    tiposDeAgenda: tipos.length,
    agentes: agentes.length,
    automacoes: automacoes.length,
    automacoesParaRevisar,
    etiquetas: contar(configOrigem?.canonical_conversation_tags),
    macros: contar(config.macros),
  };
}
