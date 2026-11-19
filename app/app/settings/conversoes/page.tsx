import { LinksRastreaveis } from "./_linksRastreaveis";
import { listarLinks, metricasLinks } from "@/lib/plataformas-de-anuncio/rastreio/links";
/**
 * Configurações → Conversões. Onde o dono do tráfego conecta a conta de anúncios
 * e vê quais vendas foram (ou não foram) reportadas de volta.
 *
 * ── Por que esta tela nasce JUNTO com o mecanismo, e não depois ──────────────
 *
 * Invariante 6 da doutrina de restrição de canal: "nenhum mecanismo de backend
 * pode depender de estado configurável que não tenha tela para ver, tela para
 * mudar, e caminho visível de falha". A #144 mediu o preço de ignorar isso —
 * rodízio e visibilidade por atendente existiam INTEIROS, sem tela, e um
 * contribuidor abriu issue pedindo a feature que já estava construída.
 *
 * O handler de conversões teria caído no mesmo buraco, e pior: a falha mais
 * comum dele (`sem_valor`) é ACIONÁVEL por quem opera. Sem esta lista, "a Meta
 * não recebe minhas vendas" não teria resposta em lugar nenhum do produto.
 *
 * ── Por que ADMIN CLIENT para ler, diferente de `settings/marca` ─────────────
 *
 * A tela da marca lê `organizations` pelo client de sessão, porque a RLS
 * entrega essa linha a qualquer membro. Aqui não existe policy nenhuma:
 * `ad_platform_connections` e `ad_conversion_dispatches` têm RLS ligada com ZERO
 * policies e grants revogados de anon/authenticated (0204), exatamente para não
 * serem alcançáveis pela anon key que vai para o browser. Pelo client de sessão
 * esta página mostraria vazio para todo mundo — o gate de papel acima é o que
 * autoriza, e a leitura privilegiada acontece no servidor.
 *
 * ── Por que `admin`, e não `manager` ────────────────────────────────────────
 *
 * O objeto é uma credencial que escreve na conta de anúncios da empresa, ao lado
 * de billing e API tokens na mesma prancheta. Mesmo gate de `settings/marca`.
 */
import { ScriptDoSite } from "./_scriptDoSite";
import { redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";
import { Info } from "@/lib/ui/icons";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import {
  contaEnviadas,
  lerEstadoDaConexao,
  lerPendencias,
  MOTIVO_LEGIVEL,
} from "@/lib/conversoes/estado-da-conexao";
import { listSelectableChannels } from "@/lib/channels/selectable";
import { traduzir } from "@/lib/i18n/dicionario";
import {
  CHAVES_DE_UTM,
  montarCodigoDeOrigemDoSite,
  TAMANHO_MAXIMO_DO_CODIGO,
} from "@/lib/leads/origem-do-site";
import { formatCentsBRL } from "@/lib/money";
import {
  faltaParaConectarOGoogleAds,
  googleAdsEstaConfigurado,
} from "@/lib/plataformas-de-anuncio/google/config";
import { lerEstadoDaConexaoGoogle } from "@/lib/plataformas-de-anuncio/google/estado-da-conexao";
import { lerEstadoDaCaptura } from "@/lib/plataformas-de-anuncio/landing-config";
import { createAdminClient } from "@/lib/supabase/admin";

import { ReprocessarConversao } from "./_reprocessar";
import { LinkDoNegocio } from "./_linkDoNegocio";
import { HistoricoDeEnvios } from "./_historico";
import { HistoricoDeCliques } from "./_historicoCliques";
import { lerHistoricoDeCliques } from "@/lib/conversoes/historico-de-cliques";
import { DiagnosticoGoogle } from "./_diagnostico";
import {
  lerDiagnosticoGoogle,
  lerFiltros,
  lerHistorico,
  rotuloDoEvento,
} from "@/lib/conversoes/historico";
import { FormularioDeCapturaDeUtm } from "./_formCapturaDeUtm";
import { FormularioDeConversoes } from "./_form";
import { FormularioDeConversoesGoogle } from "./_formGoogle";
import { IdentidadeDaConversao } from "./_identidadeDaMeta";
import { VendaPeloCanal } from "./_vendaPeloCanal";
import { LeadSubmittedCausal } from "./_leadSubmittedCausal";
import { ativacaoLeadMeta } from "@/lib/conversoes/ativacao-lead-meta";
import { vendaPeloCanalLigada } from "@/lib/conversoes/venda-pelo-canal";
import { identidadeDaMeta } from "@/lib/plataformas-de-anuncio/meta/identidade";
import { EventosParaAsPlataformas, type EtapaDoFunil } from "./_eventos";
import { FormularioDoTiktok } from "./_formTiktok";
import { SaudeDoEnvio } from "./_saude";
import { lerLivroDaJanela, resumirSaude } from "@/lib/conversoes/saude";
import { lerCredencial } from "@/lib/plataformas-de-anuncio/credenciais";
import { lerNotaDoCasamento } from "@/lib/plataformas-de-anuncio/meta/qualidade";
import { listarRegrasDeEvento } from "@/lib/conversoes/regras-de-evento";

export const metadata = { title: "Conversões" };
export const dynamic = "force-dynamic";

/** O que a volta do OAuth do Google Ads diz, traduzido — ver o callback. */
const ERRO_DO_GOOGLE_EM_PORTUGUES: Record<string, string> = {
  cancelado: "Você cancelou a autorização no Google. Nada foi conectado.",
  estado_invalido:
    'O link de conexão expirou ou é inválido. Clique em "Conectar com Google" de novo.',
  sem_codigo: "O Google não devolveu o código esperado. Tente de novo.",
  google_ads_nao_configurado:
    "Esta instalação ainda não tem as credenciais do Google Ads configuradas. Fale com quem administra o servidor.",
  troca_falhou: "Não consegui trocar o código pelo token de acesso. Tente conectar de novo.",
  sem_refresh_token:
    "O Google não devolveu a autorização de longa duração esperada. Tente conectar de novo.",
  cifra_indisponivel:
    "Esta instalação está sem a chave mestra de criptografia, e o token não foi gravado. Quem instalou o sistema precisa configurá-la.",
  erro_ao_gravar: "Não consegui gravar a conexão agora. Tente de novo em instantes.",
};

export default async function ConversoesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }
  const parametros = await searchParams;
  const { erro: erroDoGoogle, ok: okDoGoogle } = parametros;
  const aba: "configuracao" | "eventos" | "saude" | "historico" | "diagnostico" | "links" =
    parametros.aba === "eventos" ||
    parametros.aba === "saude" ||
    parametros.aba === "historico" ||
    parametros.aba === "diagnostico" ||
    parametros.aba === "links"
      ? parametros.aba
      : "configuracao";

  const admin = createAdminClient();
  const [
    estado,
    pendencias,
    enviadas,
    estadoGoogle,
    estadoDaCaptura,
    canais,
    organizacao,
    capturaGoogle,
    etapas,
    regrasDeEvento,
    estadoTiktok,
  ] = await Promise.all([
    lerEstadoDaConexao(admin, activeOrg.orgId),
    lerPendencias(admin, activeOrg.orgId),
    contaEnviadas(admin, activeOrg.orgId),
    lerEstadoDaConexaoGoogle(admin, activeOrg.orgId),
    lerEstadoDaCaptura(admin, "meta_ads_landing_pages", activeOrg.orgId),
    // Os números conectados viram SUGESTÃO no formulário de captura. Falhar
    // aqui não pode derrubar a tela inteira: sem sugestão, a pessoa digita.
    listSelectableChannels(admin, activeOrg.orgId).catch(() => []),
    // O `slug` é o `[org]` da rota pública, e não está no `ActiveOrg`.
    admin
      .from("organizations")
      .select("slug, settings, meta_lead_birth_enabled_at")
      .eq("id", activeOrg.orgId)
      .maybeSingle(),
    lerEstadoDaCaptura(admin, "google_ads_landing_pages", activeOrg.orgId),
    admin
      .from("crm_stages")
      .select("id, name, pipeline_id, crm_pipelines(name)")
      .eq("organization_id", activeOrg.orgId)
      .eq("is_won", false)
      .eq("is_lost", false)
      .order("position"),
    // Falha na leitura das regras não derruba a tela: a aba avisa e o resto fica.
    listarRegrasDeEvento(admin, activeOrg.orgId).catch(() => null),
    lerEstadoDaConexao(admin, activeOrg.orgId, "tiktok_ads"),
  ]);
  // O nome que a pessoa reconhece para cada evento de etapa, das duas
  // plataformas — o Histórico e as pendências leem daqui.
  const nomePorEtapa = new Map((etapas.data ?? []).map((e) => [e.id, e.name]));
  const rotulosDeEtapa = (regrasDeEvento ?? []).map((r) => ({
    eventName: r.chave,
    label: r.nome || (r.etapaId ? (nomePorEtapa.get(r.etapaId) ?? "") : ""),
  }));
  const linhaDaOrganizacao = organizacao.data as unknown as {
    slug: string | null;
    settings?: unknown;
    meta_lead_birth_enabled_at?: unknown;
  } | null;
  const slug = linhaDaOrganizacao?.slug ?? null;
  // Página / WABA gravadas pela tela (#2098) — a MESMA leitura que a credencial
  // faz no caminho do envio, para a tela e o envio nunca divergirem.
  const identidadeMeta = identidadeDaMeta(linhaDaOrganizacao?.settings);
  // As regras de etapa da Meta têm dois destinos: a conexão direta OU a ponte
  // do canal da conversa (a mesma chave da venda). Escondê-las sem a conexão
  // direta deixava quem só tem o canal com regras que enviam e que ninguém vê.
  const vendaPeloCanal = vendaPeloCanalLigada(linhaDaOrganizacao?.settings);
  // Etapas abertas agrupadas por funil, na ordem do funil; a primeira de cada
  // funil é onde o lead nasce (a sugestão "Novo lead" do recomendado).
  const vistosOsFunis = new Set<string>();
  const etapasAbertas: Array<EtapaDoFunil & { primeira: boolean }> = (
    (etapas.data ?? []) as Array<{
      id: string;
      name: string;
      pipeline_id: string;
      crm_pipelines: { name: string } | Array<{ name: string }> | null;
    }>
  )
    .map((e) => ({
      id: e.id,
      nome: e.name,
      pipelineId: e.pipeline_id,
      funil:
        (Array.isArray(e.crm_pipelines) ? e.crm_pipelines[0] : e.crm_pipelines)?.name ?? "Funil",
    }))
    .sort((a, b) => a.funil.localeCompare(b.funil))
    .map((e) => {
      const primeira = !vistosOsFunis.has(e.pipelineId);
      vistosOsFunis.add(e.pipelineId);
      return { id: e.id, nome: e.nome, funil: e.funil, primeira };
    });
  // As abas de leitura só consultam o que mostram: a de configuração não paga
  // o histórico, e o histórico não paga o diagnóstico.
  const filtrosDoHistorico = lerFiltros(parametros);
  const historico =
    aba === "historico"
      ? await lerHistorico(admin, activeOrg.orgId, filtrosDoHistorico).catch(() => null)
      : null;
  const historicoCliques =
    aba === "historico"
      ? await lerHistoricoDeCliques(admin, activeOrg.orgId).catch(() => null)
      : null;
  const diagnostico =
    aba === "diagnostico"
      ? await lerDiagnosticoGoogle(admin, activeOrg.orgId, {
          instalacaoConfigurada: googleAdsEstaConfigurado(estadoGoogle.api),
          habilitada: estadoGoogle.habilitada,
          temRefreshToken: estadoGoogle.temRefreshToken,
          customerId: estadoGoogle.customerId,
          temAcaoDeVenda: Boolean(estadoGoogle.conversionActionId),
          etapasAbertas: etapasAbertas.length,
        }).catch(() => null)
      : null;

  const saude =
    aba === "saude"
      ? await lerLivroDaJanela(admin, activeOrg.orgId, 7)
          .then(resumirSaude)
          .catch(() => null)
      : null;
  // A nota da Meta é lida com a credencial de conversões; sem ela, fica de fora.
  const credencialMeta =
    aba === "saude"
      ? await lerCredencial(admin, activeOrg.orgId, "meta_ads", { exigirAcaoDeVenda: false })
      : null;
  const notaDaMeta = credencialMeta?.ok
    ? await lerNotaDoCasamento(credencialMeta.credencial)
    : null;

  const links =
    aba === "links" ? await listarLinks(admin, activeOrg.orgId).catch(() => null) : null;
  const metricas =
    aba === "links" ? await metricasLinks(admin, activeOrg.orgId).catch(() => null) : null;

  const numerosConectados = canais
    .map((c) => c.phone_number)
    .filter((n): n is string => Boolean(n));
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  /**
   * O exemplo do link é GERADO aqui, e não escrito à mão.
   *
   * Um exemplo fixo envelhece: no dia em que o contrato mudar, a tela passa a
   * ensinar um link que a ingestão não reconhece — e o defeito só apareceria na
   * atribuição de quem seguiu a instrução, meses depois. Gerando pelo mesmo
   * módulo que a ingestão lê, o exemplo é verdadeiro por construção.
   */
  const codigoDeExemplo =
    montarCodigoDeOrigemDoSite({ utm_source: "instagram", utm_campaign: "promo-junina" }) ?? "";
  const linkDeExemplo = `https://wa.me/5511999999999?text=${encodeURIComponent(
    `${t("Olá! Vim pelo site.")} ${codigoDeExemplo}`.trim(),
  )}`;

  return (
    <div className="flex w-full flex-col gap-4">
      {/* O nome da tela já está na aba da casca; este título é só para leitor de tela. */}
      <h2 className="sr-only">{t("Conversões")}</h2>

      {/* Seis abas num trilho: no celular ele rola de lado em vez de quebrar o nome em três linhas. */}
      <nav className={cn(trilhoSegmentado, "self-start")} aria-label={t("Seções de conversões")}>
        {(
          [
            ["configuracao", t("Configuração")],
            ["eventos", t("Eventos para as plataformas")],
            ["saude", t("Saúde do envio")],
            ["historico", t("Histórico de envios")],
            ["diagnostico", t("Diagnóstico")],
            ["links", t("Links rastreáveis")],
          ] as const
        ).map(([chave, rotulo]) => (
          <a
            key={chave}
            href={chave === "configuracao" ? "?" : `?aba=${chave}`}
            aria-current={aba === chave ? "page" : undefined}
            className={opcaoSegmentada(aba === chave)}
          >
            {rotulo}
          </a>
        ))}
      </nav>

      {aba === "configuracao" ? (
        // Revisão visual de 18/11/2026: texto não fica solto no fundo cinza.
        <p className="flex items-start gap-3 rounded-xl bg-surface p-4 text-[15px] leading-snug text-muted-foreground shadow-sm sm:p-5 lg:text-sm">
          <Info size={18} aria-hidden className="mt-0.5 shrink-0 text-accent-500" />
          {t(
            "Quando um negócio que veio de anúncio é marcado como ganho, o valor da venda volta para a plataforma que trouxe o cliente. É esse retorno que ensina o anúncio a procurar mais gente parecida com quem comprou.",
          )}
        </p>
      ) : null}

      {aba === "saude" ? (
        saude ? (
          <SaudeDoEnvio
            saude={saude}
            notaDaMeta={notaDaMeta}
            metaConectada={Boolean(credencialMeta?.ok)}
            idioma={idioma}
            agora={new Date().getTime()}
          />
        ) : (
          <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
            {t(
              "Não foi possível ler o histórico de envios. Atualize a página para tentar novamente.",
            )}
          </p>
        )
      ) : aba === "eventos" ? (
        regrasDeEvento && !etapas.error ? (
          <EventosParaAsPlataformas
            regras={regrasDeEvento}
            etapas={etapasAbertas}
            metaDireta={estado.conectada}
            plataformas={{
              meta: {
                conectada: estado.conectada || vendaPeloCanal,
                modoDeTeste: Boolean(estado.testEventCode),
              },
              google: { conectada: estadoGoogle.habilitada && estadoGoogle.temRefreshToken },
              tiktok: {
                conectada: estadoTiktok.conectada && estadoTiktok.habilitada,
                modoDeTeste: Boolean(estadoTiktok.testEventCode),
              },
            }}
            leadNoCliqueLigado={
              ativacaoLeadMeta(linhaDaOrganizacao?.meta_lead_birth_enabled_at) !== null
            }
          />
        ) : (
          <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
            {t("Não foi possível ler as regras. Atualize a página para tentar novamente.")}
          </p>
        )
      ) : aba === "links" ? (
        links ? (
          <LinksRastreaveis links={links} metricas={metricas} idioma={idioma} />
        ) : (
          <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
            {t("Não foi possível ler os links. Atualize a página para tentar novamente.")}
          </p>
        )
      ) : aba === "historico" ? (
        historico ? (
          <div className="flex flex-col gap-8">
            <HistoricoDeEnvios
              linhas={historico.linhas}
              total={historico.total}
              filtros={filtrosDoHistorico}
              regras={rotulosDeEtapa}
              idioma={idioma}
            />
            {historicoCliques ? (
              <HistoricoDeCliques linhas={historicoCliques} idioma={idioma} />
            ) : (
              <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
                {t(
                  "Não consegui ler o histórico de cliques agora. Atualize a página em instantes.",
                )}
              </p>
            )}
          </div>
        ) : (
          <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
            {t("Não consegui ler o histórico agora. Atualize a página em instantes.")}
          </p>
        )
      ) : aba === "diagnostico" ? (
        diagnostico ? (
          <DiagnosticoGoogle itens={diagnostico} idioma={idioma} />
        ) : (
          <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
            {t("Não consegui ler o diagnóstico agora. Atualize a página em instantes.")}
          </p>
        )
      ) : (
        <>
          {erroDoGoogle && (
            <div className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
              {t(
                ERRO_DO_GOOGLE_EM_PORTUGUES[erroDoGoogle] ??
                  "Não consegui conectar com o Google Ads.",
              )}
            </div>
          )}
          {okDoGoogle && (
            <div className="rounded-xl bg-success-bg p-4 text-sm text-success-fg">
              {t("Google Ads autorizado. Agora informe a conta e a ação de conversão abaixo.")}
            </div>
          )}

          {estado.conectada && !estado.habilitada && (
            <div className="rounded-xl bg-warning-bg p-4 text-sm text-warning-fg">
              {t(
                "O envio está pausado. As vendas continuam sendo registradas aqui, mas não vão para a plataforma enquanto isto estiver desligado.",
              )}
            </div>
          )}

          {estado.testEventCode && (
            <div className="rounded-xl bg-info-bg p-4 text-sm text-info-fg">
              {t(
                "Modo de teste ligado: as vendas vão marcadas como teste e não contam para a otimização. Apague o código de teste quando terminar de conferir.",
              )}
            </div>
          )}

          <FormularioDeConversoes estado={estado} idioma={idioma} />
          {organizacao.error || !linhaDaOrganizacao ? (
            <p role="alert" className="rounded-xl bg-error-bg p-4 text-sm text-error-fg">
              {t(
                "Não foi possível ler a ativação de LeadSubmitted. Atualize a página para tentar novamente.",
              )}
            </p>
          ) : (
            <LeadSubmittedCausal
              key={`${activeOrg.orgId}:${ativacaoLeadMeta(linhaDaOrganizacao.meta_lead_birth_enabled_at) !== null}`}
              ligado={ativacaoLeadMeta(linhaDaOrganizacao.meta_lead_birth_enabled_at) !== null}
              idioma={idioma}
            />
          )}
          <VendaPeloCanal ligada={vendaPeloCanal} idioma={idioma} />
          {estado.conectada && (
            <IdentidadeDaConversao
              pageId={identidadeMeta.pageId}
              whatsappBusinessAccountId={identidadeMeta.whatsappBusinessAccountId}
              idioma={idioma}
            />
          )}
          <p className="rounded-xl bg-surface p-4 text-sm text-text-muted shadow-sm">
            {t(
              "O que cada etapa, agendamento ou etiqueta manda para a Meta, o Google e o TikTok fica em",
            )}{" "}
            <a href="?aba=eventos" className="font-medium text-accent underline underline-offset-2">
              {t("Eventos para as plataformas")}
            </a>
            .
          </p>
          <FormularioDeConversoesGoogle
            estado={estadoGoogle}
            idioma={idioma}
            configurado={googleAdsEstaConfigurado(estadoGoogle.api)}
            dataManagerConfigurado={googleAdsEstaConfigurado("data_manager")}
            falta={faltaParaConectarOGoogleAds(estadoGoogle.api)}
            podeCriarAcao={googleAdsEstaConfigurado("google_ads")}
          />

          <FormularioDoTiktok estado={estadoTiktok} />

          {slug && (
            <FormularioDeCapturaDeUtm
              plataforma="google"
              estado={capturaGoogle}
              idioma={idioma}
              slug={slug}
              numerosConectados={numerosConectados}
            />
          )}

          <p className="px-1 text-[13px] leading-snug text-muted-foreground">
            {t(
              "Aceite da API não confirma atribuição ao anúncio. Confira os diagnósticos no gerenciador da plataforma. Depois de corrigir uma pendência, use o botão de reprocessamento.",
            )}
          </p>
          <Card className="flex flex-col gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="ds-titulo-de-cartao text-foreground">
                {t("Conversões que não foram reportadas")}
              </h3>
              <span className="text-[13px] text-muted-foreground">
                {enviadas} {t("conversões aceitas pela plataforma")}
              </span>
            </div>

            {pendencias.length === 0 ? (
              <p className="rounded-lg bg-surface-elevated p-4 text-sm text-muted-foreground">
                {/*
              Ausência de pendência tem DUAS causas com significados opostos, e
              dizer só "tudo certo" esconderia a segunda: ou nada falhou, ou nunca
              fechou uma venda vinda de anúncio. Quem acabou de conectar precisa
              saber que a lista vazia ainda não prova que funciona.
            */}
                {t(
                  "Nenhuma pendência. Ainda pode não haver vendas ou qualificações com origem em anúncio.",
                )}
              </p>
            ) : (
              <div className="-mx-4 overflow-x-auto sm:-mx-5">
                <table className="w-full text-sm">
                  <thead className="text-left text-[13px] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("Negócio")}</th>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("Evento")}</th>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("Origem")}</th>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("Valor")}</th>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("O que houve")}</th>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("Quando")}</th>
                      <th className="px-4 py-3 font-medium sm:px-5">{t("Próximo passo")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendencias.map((p) => (
                      <tr key={`${p.leadId}:${p.evento}`} className="border-t align-top">
                        <td className="px-4 py-3 sm:px-5">
                          <LinkDoNegocio className="underline underline-offset-2" leadId={p.leadId}>
                            {p.tituloDoLead ?? t("(sem título)")}
                          </LinkDoNegocio>
                        </td>
                        <td className="px-4 py-3 sm:px-5">
                          {p.evento.startsWith("MetaEtapa:")
                            ? [
                                t("Entrada na etapa"),
                                rotulosDeEtapa.find((r) => r.eventName === p.evento)?.label,
                              ]
                                .filter(Boolean)
                                .join(" ")
                            : t(rotuloDoEvento(p.evento, rotulosDeEtapa))}
                        </td>
                        <td className="px-4 py-3 sm:px-5">
                          {p.plataforma === "meta_ads"
                            ? "Meta Ads"
                            : p.plataforma === "google_ads"
                              ? "Google Ads"
                              : "—"}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap sm:px-5">
                          {p.valorCentavos === null ? "—" : formatCentsBRL(p.valorCentavos)}
                        </td>
                        <td className="px-4 py-3 sm:px-5">
                          <span>{t(MOTIVO_LEGIVEL[p.motivo ?? ""] ?? p.motivo ?? "—")}</span>
                          {p.detalhe && (
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {p.detalhe}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-muted-foreground sm:px-5">
                          {new Date(p.tentadoEm).toLocaleString(idioma)}
                        </td>
                        <td className="px-4 py-3 sm:px-5">
                          <ReprocessarConversao
                            leadId={p.leadId}
                            idioma={idioma}
                            evento={p.evento}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/*
        Condição 3 da decisão da #924: "quem opera encontra a explicação de como
        montar o link do WhatsApp com o código".

        Mora nesta tela porque esta é a tela da atribuição — a mesma que já
        responde "a Meta recebeu minhas vendas?". O mecanismo do site não tem
        outra superfície: sem este texto, o contrato do link existiria só no
        código, e quem monta o botão da landing page não teria onde descobrir o
        formato nem os limites.
      */}
          {slug ? (
            <ScriptDoSite
              slug={slug}
              google={capturaGoogle}
              meta={estadoDaCaptura}
              idioma={idioma}
            />
          ) : null}
          {/* Sem cartão por fora: o formulário de captura aqui dentro já é um cartão. */}
          <section className="flex flex-col gap-3">
            <h3 className="ds-titulo-de-cartao px-1 text-foreground">
              {t("Quem chegou pelo site")}
            </h3>
            <p className="max-w-2xl px-1 text-sm text-muted-foreground">
              {t(
                "Quando a pessoa vê a campanha numa página sua e toca num botão que abre o WhatsApp, o link desse botão pode levar a origem junto. O código abaixo vai no texto da mensagem, e a conversa entra no CRM já com a origem do site.",
              )}
            </p>

            <div className="rounded-xl bg-surface p-4 text-sm shadow-sm sm:p-5">
              <p className="font-medium">{t("Como montar o link do botão")}</p>
              <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5">
                <li>
                  {t(
                    "Monte o texto que a pessoa vai enviar — uma saudação basta — e termine com o código.",
                  )}
                </li>
                <li>
                  {t(
                    "Troque o número pelo WhatsApp da empresa e o texto pelo seu, mantendo o código no fim:",
                  )}
                </li>
              </ol>
              <code className="mt-3 block overflow-x-auto rounded-md bg-surface-elevated p-2 text-xs break-all">
                {linkDeExemplo}
              </code>
              {/*
            A LISTA DE CHAVES VEM DO MÓDULO, e não da frase — mesma razão que o
            exemplo logo acima é gerado e não escrito à mão. Enquanto os nomes
            moravam dentro do texto traduzido, acrescentar uma chave exigia
            lembrar de dois arquivos, e esquecer o segundo deixava a tela
            ensinando uma lista incompleta em português e em espanhol.

            O nome entra FORA do `t()` de propósito: `traduzir()` casa a string
            EXATA, e um template literal não casaria chave nenhuma.
          */}
              <p className="mt-3 text-xs text-muted-foreground">
                {t("Este exemplo foi gerado por esta tela. Os campos que o código aceita são:")}{" "}
                {CHAVES_DE_UTM.join(", ")}.
              </p>
            </div>

            {/*
          O endereço de captura é o caminho RECOMENDADO, e o código acima
          continua valendo: quem já montou link com ele não precisa mexer em
          nada. A diferença é quem monta o marcador — lá é a página, aqui é o
          servidor, e por isso só este dispensa script.
        */}
            {slug ? (
              <FormularioDeCapturaDeUtm
                estado={estadoDaCaptura}
                idioma={idioma}
                slug={slug}
                numerosConectados={numerosConectados}
              />
            ) : (
              <div className="rounded-xl bg-warning-bg p-4 text-sm text-warning-fg">
                {t(
                  "Esta organização ainda não tem um apelido de URL, e o endereço de captura precisa de um. Fale com quem administra o servidor.",
                )}
              </div>
            )}

            <ul className="flex max-w-2xl list-disc flex-col gap-2 pl-6 text-sm text-muted-foreground">
              <li>
                {t(
                  "O código vale só na primeira mensagem do contato: quem recebe um link encaminhado não ganha a origem de quem encaminhou.",
                )}
              </li>
              <li>
                {t(
                  "Ele nunca sobrescreve uma origem já gravada, inclusive a de anúncio: quem chegou do Meta ou do Google antes mantém o anúncio.",
                )}
              </li>
              <li>
                {t(
                  "Só campos de campanha viajam no código, e nenhum dado pessoal: nome, telefone, e-mail e documento ficam de fora.",
                )}{" "}
                {t("O código inteiro tem um teto de")} {TAMANHO_MAXIMO_DO_CODIGO} {t("caracteres.")}
              </li>
              <li>
                {t(
                  'A origem aparece na ficha do contato e no filtro "Site (landing page)" da lista de contatos.',
                )}
              </li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
