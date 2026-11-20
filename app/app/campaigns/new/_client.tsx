"use client";
/**
 * Criar campanha (PRD §8).
 *
 * ═══ Por que SEÇÕES e não um wizard de cinco passos ═══
 *
 * O PRD recomenda o wizard; a ordem das perguntas aqui é a mesma dele
 * (Informações → Público → Mensagem → Entrega), mas numa página só. O wizard
 * acrescentaria estado de passo, navegação entre passos e rascunho parcial
 * gravado a cada etapa — máquina para um formulário que cabe numa tela. O que
 * ele daria de útil, que é não deixar apertar "enviar" antes de conferir, já
 * existe: criar uma campanha cria um RASCUNHO, e preparar/testar/iniciar são
 * ações da tela de detalhe, cada uma com sua confirmação.
 *
 * A prévia do público fica ao lado do filtro, e não depois: o número que o
 * operador precisa ver antes de apertar é "quantas pessoas isto pega".
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  useCriarCampanha,
  useModelosDaCampanha,
  usePreviaDaAudiencia,
} from "@/hooks/campanhas/useCampanhas";
import { channelLabel, useChannelSessions } from "@/hooks/channels/useChannelSessions";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { useAgentesPublicados, useEtapas, useFunis } from "@/hooks/campanhas/useDestinoDaCampanha";
import { VARIAVEIS_DA_CAMPANHA, DESCRICAO_DA_VARIAVEL } from "@/lib/campanhas/renderizador";

import {
  ModeloDaCampanha,
  variaveisIncompletas,
  type EscolhaDoModelo,
} from "../_components/ModeloDaCampanha";
import { VelocidadeDaCampanha, type Velocidade } from "../_components/VelocidadeDaCampanha";
import {
  CONTEUDO_VAZIO,
  EditorDeEmail,
  conteudoPronto,
  type ConteudoDoEmail,
} from "../_components/EditorDeEmail";
import { useDominiosDeEmail } from "@/hooks/email/useDominiosDeEmail";
import { useActiveOrg } from "@/hooks/auth/AuthProvider";
import {
  IndicadorDosPassos,
  ModelosDeCampanha,
  PreviaNoCelular,
} from "@/components/nautilus/CampanhaEmPassos";
import {
  PASSOS_DA_CAMPANHA,
  faltaNoPasso,
  primeiroPassoPendente,
  type FaltaDaCampanha,
  type ModeloDeCampanha,
  type PassoDaCampanha,
} from "@/lib/nautilus/campanha-em-passos";

export function NovaCampanha() {
  const t = useT();
  const router = useRouter();
  const canais = useChannelSessions();
  const criar = useCriarCampanha();
  const previa = usePreviaDaAudiencia();

  const [nome, setNome] = useState("");
  const [canal, setCanal] = useState("");
  const [baseLegal, setBaseLegal] = useState<"consent" | "legitimate_interest">("consent");
  const [liaRef, setLiaRef] = useState("");
  const [comAlgumaTag, setComAlgumaTag] = useState("");
  const [semTags, setSemTags] = useState("");
  const [semInteracao, setSemInteracao] = useState("");
  const [limite, setLimite] = useState("100");
  const [texto, setTexto] = useState("");
  const [intervalo, setIntervalo] = useState("");
  const [janelaInicio, setJanelaInicio] = useState("");
  const [janelaFim, setJanelaFim] = useState("");
  const [tetoDiario, setTetoDiario] = useState("");
  const [tetoHorario, setTetoHorario] = useState("");
  const [extras, setExtras] = useState<string[]>([]);
  const [funil, setFunil] = useState("");
  const [etapa, setEtapa] = useState("");
  const [agente, setAgente] = useState("");
  const [funilDoPublico, setFunilDoPublico] = useState("");
  const [etapaDoPublico, setEtapaDoPublico] = useState("");
  const [modelo, setModelo] = useState<EscolhaDoModelo | null>(null);
  const [velocidade, setVelocidade] = useState<Velocidade>("gradual");
  // Nautilus (9912): a campanha de e-mail.
  const [tipo, setTipo] = useState<"whatsapp" | "email">("whatsapp");
  const ehEmail = tipo === "email";
  const [dominioId, setDominioId] = useState("");
  const [remetente, setRemetente] = useState("contato");
  const [nomeRemetente, setNomeRemetente] = useState("");
  const [conteudoEmail, setConteudoEmail] = useState<ConteudoDoEmail>(CONTEUDO_VAZIO);
  const [passo, setPasso] = useState<PassoDaCampanha>("publico");
  const [modeloDePartida, setModeloDePartida] = useState<string | null>(null);
  const dominios = useDominiosDeEmail(ehEmail);
  const orgAtiva = useActiveOrg();
  const dominioEscolhido = (dominios.data ?? []).find((d) => d.id === dominioId) ?? null;

  // O que o número escolhido aceita: texto livre (QR) ou modelo aprovado
  // (oficial). Quem decide é o servidor, pela capability do canal.
  const doCanal = useModelosDaCampanha(canal);
  const ehOficial = doCanal.data?.modo === "template";
  // Rápida só no número oficial: trocar para um número por QR volta a gradual.
  const rapida = ehOficial && velocidade === "rapida";
  const providerDoCanal = (canais.data ?? []).find((c) => c.id === canal)?.provider ?? null;
  const modeloEscolhido =
    modelo && doCanal.data
      ? (doCanal.data.modelos.find(
          (m) => m.name === modelo.name && m.language === modelo.language,
        ) ?? null)
      : null;
  const modeloPronto =
    modelo !== null &&
    modeloEscolhido !== null &&
    variaveisIncompletas(modeloEscolhido, modelo.variables).length === 0;

  const funis = useFunis();
  const etapas = useEtapas(funil || null);
  const etapasDoPublico = useEtapas(funilDoPublico || null);
  const agentes = useAgentesPublicados();

  const filtro = useMemo(
    () => ({
      com_alguma_tag: listar(comAlgumaTag),
      sem_tags: listar(semTags),
      sem_interacao_ha_dias: semInteracao ? Number(semInteracao) : null,
      funis: funilDoPublico ? [funilDoPublico] : [],
      etapas: etapaDoPublico ? [etapaDoPublico] : [],
      limite: Number(limite) || 100,
    }),
    [comAlgumaTag, semTags, semInteracao, funilDoPublico, etapaDoPublico, limite],
  );

  const temCriterio =
    filtro.com_alguma_tag.length > 0 ||
    filtro.sem_tags.length > 0 ||
    filtro.funis.length > 0 ||
    filtro.etapas.length > 0 ||
    filtro.sem_interacao_ha_dias !== null;

  const remetenteValido = /^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$/.test(
    remetente.trim().toLowerCase(),
  );
  const podeSalvar =
    nome.trim() !== "" &&
    (ehEmail
      ? dominioId !== "" && remetenteValido && conteudoPronto(conteudoEmail)
      : canal !== "" && (ehOficial ? modeloPronto : texto.trim() !== "")) &&
    temCriterio &&
    (baseLegal !== "legitimate_interest" || liaRef.trim() !== "");

  // Nautilus: na interface nova o formulário vai em passos (público, mensagem,
  // ritmo, revisar). Na antiga, `ver` é sempre verdadeiro e nada muda.
  const pronto = {
    nome: nome.trim() !== "",
    envio: ehEmail ? dominioId !== "" && remetenteValido : canal !== "",
    criterio: temCriterio,
    baseLegal: baseLegal !== "legitimate_interest" || liaRef.trim() !== "",
    mensagem: ehEmail
      ? conteudoPronto(conteudoEmail)
      : ehOficial
        ? modeloPronto
        : texto.trim() !== "",
  };
  const textoDaFalta: Record<FaltaDaCampanha, string> = {
    nome: t("Dê um nome à campanha."),
    envio: t("Escolha por onde enviar."),
    baseLegal: t("Registre a avaliação do interesse legítimo."),
    criterio: t("Escolha pelo menos um critério de público."),
    mensagem: t("Escreva a mensagem."),
  };
  const ver = (p: PassoDaCampanha) => passo === p;
  // A prévia em balão só existe para o texto livre do WhatsApp.
  const temPrevia = !ehEmail && !ehOficial;
  const indiceDoPasso = PASSOS_DA_CAMPANHA.indexOf(passo);
  const faltaAqui = faltaNoPasso(passo, pronto);
  const pendente = primeiroPassoPendente(pronto);
  const liberado = (p: PassoDaCampanha) =>
    PASSOS_DA_CAMPANHA.indexOf(p) <= PASSOS_DA_CAMPANHA.indexOf(pendente ?? "revisar");
  const irPara = (p: PassoDaCampanha) => {
    setPasso(p);
    window.scrollTo({ top: 0 });
  };
  const escolherModelo = (m: ModeloDeCampanha | null) => {
    setModeloDePartida(m?.id ?? null);
    if (!m) return;
    setNome(t(m.campos.nome));
    setSemInteracao(m.campos.semInteracaoDias);
    setTexto(t(m.campos.texto));
  };
  const canalEscolhido = (canais.data ?? []).find((c) => c.id === canal) ?? null;
  const envioEscolhido = ehEmail
    ? `${t("E-mail")} · ${remetente.trim().toLowerCase()}@${dominioEscolhido?.dominio ?? ""}`
    : `WhatsApp · ${canalEscolhido ? channelLabel(canalEscolhido, t) : "—"}`;
  const resumoDoPublico = [
    filtro.com_alguma_tag.length > 0
      ? `${t("Com alguma destas etiquetas")}: ${filtro.com_alguma_tag.join(", ")}`
      : null,
    filtro.sem_tags.length > 0
      ? `${t("Sem nenhuma destas etiquetas")}: ${filtro.sem_tags.join(", ")}`
      : null,
    filtro.sem_interacao_ha_dias !== null
      ? t("Sem falar com a gente há {n} dias").replace("{n}", String(filtro.sem_interacao_ha_dias))
      : null,
    funilDoPublico ? t("Com negócio no funil escolhido") : null,
    `${t("Máximo de contatos nesta campanha")}: ${filtro.limite}`,
  ].filter((v): v is string => Boolean(v));
  const resumoDoRitmo = [
    rapida ? t("Rápida") : null,
    intervalo && !rapida ? t("{n} s entre mensagens").replace("{n}", intervalo) : null,
    tetoDiario ? t("até {n} por dia").replace("{n}", tetoDiario) : null,
    tetoHorario ? t("até {n} por hora").replace("{n}", tetoHorario) : null,
    janelaInicio || janelaFim
      ? t("das {a}h às {b}h")
          .replace("{a}", janelaInicio || "0")
          .replace("{b}", janelaFim || "24")
      : null,
  ].filter((v): v is string => Boolean(v));

  async function salvar() {
    if (ehEmail) {
      const criadaEmail = await criar.mutateAsync({
        name: nome.trim(),
        canal: "email",
        email: {
          dominio_id: dominioId,
          remetente: remetente.trim().toLowerCase(),
          nome: nomeRemetente.trim() || null,
          assunto: conteudoEmail.assunto.trim(),
          pre_cabecalho: conteudoEmail.preCabecalho.trim() || null,
          formato: conteudoEmail.formato,
          html: conteudoEmail.formato === "html" ? conteudoEmail.html : null,
        },
        message_body: conteudoEmail.formato === "simples" ? conteudoEmail.texto.trim() : null,
        base_legal: baseLegal,
        lia_ref: liaRef.trim() || null,
        audience_filter: filtro,
        janela_inicio_hora: janelaInicio ? Number(janelaInicio) : null,
        janela_fim_hora: janelaFim ? Number(janelaFim) : null,
        teto_diario: tetoDiario ? Number(tetoDiario) : null,
        teto_horario: tetoHorario ? Number(tetoHorario) : null,
      });
      router.push(`/app/campaigns/${criadaEmail.id}`);
      return;
    }
    const criada = await criar.mutateAsync({
      name: nome.trim(),
      channel_session_id: canal,
      ...(ehOficial && modelo
        ? {
            message_mode: "template",
            provider_template_name: modelo.name,
            provider_template_language: modelo.language,
            provider_template_variables: modelo.variables,
          }
        : { message_body: texto.trim() }),
      base_legal: baseLegal,
      lia_ref: liaRef.trim() || null,
      audience_filter: filtro,
      // Na rápida o intervalo não vale (a rajada tem o próprio espaçamento).
      intervalo_segundos: intervalo && !rapida ? Number(intervalo) : null,
      velocidade: rapida ? "rapida" : "gradual",
      janela_inicio_hora: janelaInicio ? Number(janelaInicio) : null,
      janela_fim_hora: janelaFim ? Number(janelaFim) : null,
      teto_diario: tetoDiario ? Number(tetoDiario) : null,
      teto_horario: tetoHorario ? Number(tetoHorario) : null,
      channel_session_ids: ehOficial ? [] : extras,
      pipeline_id: funil || null,
      stage_id: etapa || null,
      agent_id: agente || null,
    });
    router.push(`/app/campaigns/${criada.id}`);
  }

  return (
    // Alinhado à esquerda como as outras telas de Divulgar: com `mx-auto`, o
    // título, os passos e o cartão começavam 28px para dentro do título da página.
    <div className="w-full max-w-[1100px] space-y-4" data-testid="nova-campanha">
      {/* A volta e o nome do formulário numa linha só: com o link azul numa linha
          e o título noutra, a tela tinha dois títulos empilhados sob "Divulgar". */}
      <header>
        <div className="flex items-center gap-1">
          <Link
            href="/app/campaigns"
            aria-label={t("Campanhas")}
            className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-accent hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:size-9"
          >
            <CaretLeft size={18} aria-hidden />
          </Link>
          <h2 className="ds-titulo-de-cartao text-foreground">{t("Nova campanha")}</h2>
        </div>
        <p className="mt-1 text-[15px] leading-snug text-muted-foreground lg:text-sm">
          {t("Isto cria um rascunho. Nada é enviado antes de você preparar a lista e iniciar.")}
        </p>
      </header>

      <IndicadorDosPassos atual={passo} liberado={liberado} onIr={irPara} />

      <Card className="space-y-4 p-5" hidden={!ver("publico")} data-passo="publico">
        <h3 className="ds-titulo-de-cartao text-foreground">{t("Informações")}</h3>
        <ModelosDeCampanha escolhido={modeloDePartida} onEscolher={escolherModelo} />
        <div className="space-y-2">
          <Label htmlFor="nome">{t("Nome da campanha")}</Label>
          <Input
            id="nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder={t("Ex.: Reativação de clientes parados")}
          />
        </div>
        <fieldset className="space-y-2">
          {/* Caixas de 20px e linhas de 44px no celular (36px no computador): as
              nativas de 13px eram alvo pequeno demais para o dedo. Os campos de
              escolha usam 16px no celular, senão o iPhone dá zoom ao tocar. */}
          <legend className="text-sm font-medium">{t("Enviar por")}</legend>
          <div className="flex gap-4">
            <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-9">
              <input
                type="radio"
                className="size-5 shrink-0 accent-[var(--color-accent-500)]"
                name="tipo"
                checked={!ehEmail}
                onChange={() => setTipo("whatsapp")}
              />
              {t("WhatsApp")}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-9">
              <input
                type="radio"
                className="size-5 shrink-0 accent-[var(--color-accent-500)]"
                name="tipo"
                checked={ehEmail}
                onChange={() => setTipo("email")}
              />
              {t("E-mail")}
            </label>
          </div>
        </fieldset>
        {ehEmail ? (
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="dominio">{t("Domínio de envio")}</Label>
              <select
                id="dominio"
                className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
                value={dominioId}
                onChange={(e) => setDominioId(e.target.value)}
              >
                <option value="">{t("Escolha um domínio")}</option>
                {(dominios.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.dominio}
                    {d.status === "verified" ? "" : ` (${t("aguardando o DNS")})`}
                  </option>
                ))}
              </select>
              {dominios.data?.length === 0 && (
                <p className="text-sm text-warning-fg">
                  {t(
                    "Nenhum domínio cadastrado. Adicione em Campanhas › Configuração › E-mail de campanhas.",
                  )}
                </p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="remetente">{t("Endereço do remetente")}</Label>
                <div className="flex items-center gap-1">
                  <Input
                    id="remetente"
                    value={remetente}
                    onChange={(e) => setRemetente(e.target.value)}
                  />
                  <span className="shrink-0 text-sm text-muted-foreground">
                    @{dominioEscolhido?.dominio ?? "…"}
                  </span>
                </div>
                {!remetenteValido && (
                  <p className="text-sm text-destructive">
                    {t("Use só letras, números, ponto, hífen ou sublinhado.")}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="nome-remetente">{t("Nome que aparece (opcional)")}</Label>
                <Input
                  id="nome-remetente"
                  value={nomeRemetente}
                  maxLength={80}
                  onChange={(e) => setNomeRemetente(e.target.value)}
                  placeholder={orgAtiva?.name ?? ""}
                />
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <Label htmlFor="canal">{t("Enviar pelo número")}</Label>
              <select
                id="canal"
                className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
                value={canal}
                onChange={(e) => {
                  setCanal(e.target.value);
                  // Cada número tem os próprios modelos: o escolhido no outro não vale aqui.
                  setModelo(null);
                }}
              >
                <option value="">{t("Escolha um número")}</option>
                {(canais.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {channelLabel(c, t)}
                  </option>
                ))}
              </select>
              {canais.data?.length === 0 && (
                <p className="text-sm text-warning-fg">
                  {t("Nenhum número conectado. Conecte um em Conexões antes de criar a campanha.")}{" "}
                  {/* O aviso leva a saída junto: sem link, a pessoa tinha de achar Conexões no menu. */}
                  <Link
                    href="/app/connections"
                    className="font-medium underline underline-offset-2"
                  >
                    {t("Ir para Conexões")}
                  </Link>
                </p>
              )}
            </div>

            {ehOficial && (canais.data ?? []).length > 1 && (
              <p className="text-sm text-muted-foreground">
                {t(
                  "Campanha com modelo aprovado sai por um número só: cada número tem os próprios modelos na plataforma.",
                )}
              </p>
            )}
            {!ehOficial && (canais.data ?? []).length > 1 && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  {t("Falar também por estes números")}
                </legend>
                <p className="text-sm text-muted-foreground">
                  {t(
                    "A campanha reveza entre os números marcados, escolhendo a cada envio o que tem mais folga no teto do dia. Quem já conversa com você por um deles recebe por esse mesmo, para não chegar de um número desconhecido.",
                  )}
                </p>
                {(canais.data ?? [])
                  .filter((c) => c.id !== canal)
                  .map((c) => (
                    <label
                      key={c.id}
                      className="flex min-h-11 items-center gap-2 text-sm lg:min-h-9"
                    >
                      <input
                        type="checkbox"
                        className="size-5 shrink-0 accent-[var(--color-accent-500)]"
                        checked={extras.includes(c.id)}
                        onChange={(e) =>
                          setExtras((atual) =>
                            e.target.checked ? [...atual, c.id] : atual.filter((id) => id !== c.id),
                          )
                        }
                      />
                      {channelLabel(c, t)}
                    </label>
                  ))}
                {extras.length > 0 && (
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "Atenção: o intervalo e os tetos da CAMPANHA somam todos os números. Para o rodízio aumentar o volume, deixe o ritmo da campanha em branco e cada número usa o dele.",
                    )}
                  </p>
                )}
              </fieldset>
            )}
          </>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("Base legal do envio")}</legend>
          <p className="text-sm text-muted-foreground">
            {t(
              "Quem recebe pode perguntar por que recebeu, e a resposta precisa existir antes do envio.",
            )}
          </p>
          <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-9">
            <input
              type="radio"
              className="size-5 shrink-0 accent-[var(--color-accent-500)]"
              name="base-legal"
              value="consent"
              checked={baseLegal === "consent"}
              onChange={() => setBaseLegal("consent")}
            />
            {t("Consentimento: estas pessoas pediram para receber")}
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-9">
            <input
              type="radio"
              className="size-5 shrink-0 accent-[var(--color-accent-500)]"
              name="base-legal"
              value="legitimate_interest"
              checked={baseLegal === "legitimate_interest"}
              onChange={() => setBaseLegal("legitimate_interest")}
            />
            {t("Interesse legítimo, com avaliação (LIA) registrada")}
          </label>
          {baseLegal === "legitimate_interest" && (
            <div className="space-y-2">
              <Label htmlFor="lia">{t("Referência da avaliação (LIA)")}</Label>
              <Input
                id="lia"
                value={liaRef}
                onChange={(e) => setLiaRef(e.target.value)}
                placeholder={t("Ex.: LIA-2026-01")}
              />
            </div>
          )}
        </fieldset>
      </Card>

      <Card className="space-y-4 p-5" hidden={!ver("publico")} data-passo="publico">
        <h3 className="ds-titulo-de-cartao text-foreground">{t("Público")}</h3>
        <p className="text-sm text-muted-foreground">
          {t(
            "Escolha pelo menos um critério. Uma lista sem recorte ninguém confere antes de enviar.",
          )}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="com-tags">{t("Com alguma destas etiquetas")}</Label>
            <Input
              id="com-tags"
              value={comAlgumaTag}
              onChange={(e) => setComAlgumaTag(e.target.value)}
              placeholder={t("separe por vírgula")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sem-tags">{t("Sem nenhuma destas etiquetas")}</Label>
            <Input
              id="sem-tags"
              value={semTags}
              onChange={(e) => setSemTags(e.target.value)}
              placeholder={t("separe por vírgula")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="silencio">{t("Sem falar com a gente há (dias)")}</Label>
            <Input
              id="silencio"
              type="number"
              min={1}
              value={semInteracao}
              onChange={(e) => setSemInteracao(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pub-funil">{t("Com negócio no funil")}</Label>
            <select
              id="pub-funil"
              className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
              value={funilDoPublico}
              onChange={(e) => {
                setFunilDoPublico(e.target.value);
                setEtapaDoPublico("");
              }}
            >
              <option value="">{t("Qualquer um")}</option>
              {(funis.data ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pub-etapa">{t("Na etapa")}</Label>
            <select
              id="pub-etapa"
              className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
              value={etapaDoPublico}
              onChange={(e) => setEtapaDoPublico(e.target.value)}
              disabled={!funilDoPublico}
            >
              <option value="">{t("Qualquer etapa")}</option>
              {(etapasDoPublico.data ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="limite">{t("Máximo de contatos nesta campanha")}</Label>
            <Input
              id="limite"
              type="number"
              min={1}
              max={5000}
              value={limite}
              onChange={(e) => setLimite(e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={!temCriterio || previa.isPending}
            onClick={() =>
              previa.mutate({
                audience_filter: filtro,
                ...(ehEmail ? { canal: "email" as const } : {}),
                message_body: ehEmail
                  ? [
                      conteudoEmail.assunto,
                      conteudoEmail.preCabecalho,
                      conteudoEmail.formato === "html" ? conteudoEmail.html : conteudoEmail.texto,
                    ].join("\n")
                  : ehOficial
                    ? ""
                    : texto,
                ...(ehOficial && modelo
                  ? {
                      modelo: {
                        channel_session_id: canal,
                        name: modelo.name,
                        language: modelo.language,
                        variables: modelo.variables,
                      },
                    }
                  : {}),
              })
            }
          >
            {previa.isPending ? t("Contando…") : t("Ver quantas pessoas")}
          </Button>
          {previa.data && (
            <p className="text-sm">
              <strong>{previa.data.elegiveis}</strong> {t("podem receber")}
              {previa.data.excluidos > 0 ? ` · ${previa.data.excluidos} ${t("ficam de fora")}` : ""}
            </p>
          )}
        </div>
        {previa.data && previa.data.excluidos > 0 && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {Object.entries(previa.data.motivos).map(([motivo, quantos]) => (
              <li key={motivo}>
                {quantos} — {t(previa.data!.legenda[motivo] ?? motivo)}
              </li>
            ))}
          </ul>
        )}
        {previa.data?.truncado && (
          <p className="text-sm text-warning">
            {t(
              "O recorte bateu o teto de 20.000 negócios desta prévia — a lista pode estar incompleta. Refine o filtro para ver o todo.",
            )}
          </p>
        )}
      </Card>

      {/* O passo da mensagem em duas colunas: o que se escreve à esquerda e, ao
          lado, como chega no celular (só no texto livre: modelo aprovado e
          e-mail trazem a própria prévia). */}
      <div
        hidden={!ver("mensagem")}
        className={cn(
          ver("mensagem") && "grid items-start gap-4",
          ver("mensagem") && temPrevia && "lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]",
        )}
      >
        <div className="min-w-0 space-y-4">
          <Card className="space-y-4 p-5" hidden={!ver("mensagem")} data-passo="mensagem">
            <h3 className="ds-titulo-de-cartao text-foreground">
              {ehEmail ? t("E-mail") : t("Mensagem")}
            </h3>
            {ehEmail ? (
              <EditorDeEmail
                valor={conteudoEmail}
                onChange={setConteudoEmail}
                nomeDaEmpresa={nomeRemetente.trim() || orgAtiva?.name || t("Sua empresa")}
              />
            ) : ehOficial ? (
              <ModeloDaCampanha
                channelSessionId={canal}
                provider={providerDoCanal}
                valor={modelo}
                onChange={setModelo}
              />
            ) : (
              <>
                <Textarea
                  rows={6}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  placeholder={t("Escreva como você falaria com uma pessoa só.")}
                  aria-label={t("Texto da mensagem")}
                />
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p>{t("Você pode usar:")}</p>
                  <ul className="space-y-1">
                    {VARIAVEIS_DA_CAMPANHA.map((v) => (
                      <li key={v}>
                        <button
                          type="button"
                          className="rounded-full bg-surface-elevated px-2.5 py-1 font-mono text-xs transition-colors hover:bg-neutral-200"
                          onClick={() => setTexto((atual) => `${atual}{{${v}}}`)}
                        >
                          {`{{${v}}}`}
                        </button>{" "}
                        — {t(DESCRICAO_DA_VARIAVEL[v])}
                      </li>
                    ))}
                  </ul>
                  <p>
                    {t(
                      'Para não depender do dado, ponha um texto de reserva: {{primeiro_nome|"aluno"}}.',
                    )}
                  </p>
                  <p>
                    {t(
                      "Quem não tiver o dado que a mensagem usa fica de fora, com o motivo na lista — mensagem com buraco não sai.",
                    )}
                  </p>
                </div>
              </>
            )}
          </Card>

          {!ehEmail && (
            <Card className="space-y-4 p-5" hidden={!ver("mensagem")} data-passo="mensagem">
              <h3 className="ds-titulo-de-cartao text-foreground">{t("Quem responder")}</h3>
              <p className="text-sm text-muted-foreground">
                {t(
                  "Em branco, tudo segue como hoje: o card nasce no funil do número e quem atende é o agente publicado nele.",
                )}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="funil">{t("Vira card no funil")}</Label>
                  <select
                    id="funil"
                    className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
                    value={funil}
                    onChange={(e) => {
                      setFunil(e.target.value);
                      setEtapa("");
                    }}
                  >
                    <option value="">{t("Funil do número (padrão)")}</option>
                    {(funis.data ?? []).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="etapa">{t("Na etapa")}</Label>
                  <select
                    id="etapa"
                    className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
                    value={etapa}
                    onChange={(e) => setEtapa(e.target.value)}
                    disabled={!funil}
                  >
                    <option value="">{t("Primeira etapa do funil")}</option>
                    {(etapas.data ?? [])
                      .filter((e) => !e.is_won && !e.is_lost)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="agente">{t("Quem atende a resposta")}</Label>
                <select
                  id="agente"
                  className="h-11 w-full rounded-md border border-border bg-surface px-3 text-base lg:h-9 lg:text-sm"
                  value={agente}
                  onChange={(e) => setAgente(e.target.value)}
                >
                  <option value="">{t("Agente publicado no número (padrão)")}</option>
                  {(agentes.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <p className="text-sm text-muted-foreground">
                  {t(
                    "Vale só para conversas que nascem desta campanha: quem já falava com você continua com quem o atendia. Quem aborda precisa saber dizer de onde veio o contato — essa resposta tem de estar no material do agente escolhido.",
                  )}
                </p>
              </div>
            </Card>
          )}
        </div>
        {passo === "mensagem" && temPrevia && (
          <Card className="space-y-3 p-5" data-passo="mensagem">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("Como chega no celular")}</h3>
            <PreviaNoCelular texto={texto} remetente={orgAtiva?.name ?? null} />
          </Card>
        )}
      </div>

      <Card className="space-y-4 p-5" hidden={!ver("ritmo")} data-passo="ritmo">
        <h3 className="ds-titulo-de-cartao text-foreground">{t("Ritmo desta campanha")}</h3>
        {canal && !ehEmail && (
          <VelocidadeDaCampanha valor={velocidade} onChange={setVelocidade} ehOficial={ehOficial} />
        )}
        <p className="text-sm text-muted-foreground">
          {ehEmail
            ? t(
                "O e-mail sai em lotes de até 100 por minuto. Em branco, sem teto e a qualquer hora.",
              )
            : t(
                "Em branco, vale o ritmo do número (Conexões › Proteção de envio). O que você puser aqui só pode deixar mais devagar.",
              )}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {!rapida && !ehEmail && (
            <div className="space-y-2">
              <Label htmlFor="intervalo">{t("Intervalo mínimo entre mensagens (segundos)")}</Label>
              <Input
                id="intervalo"
                type="number"
                min={1}
                value={intervalo}
                onChange={(e) => setIntervalo(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="teto">{t("Máximo por dia")}</Label>
            <Input
              id="teto"
              type="number"
              min={1}
              value={tetoDiario}
              onChange={(e) => setTetoDiario(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="teto-hora">{t("Máximo por hora")}</Label>
            <Input
              id="teto-hora"
              type="number"
              min={1}
              value={tetoHorario}
              onChange={(e) => setTetoHorario(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="janela-inicio">{t("Enviar só a partir das (hora)")}</Label>
            <Input
              id="janela-inicio"
              type="number"
              min={0}
              max={23}
              value={janelaInicio}
              onChange={(e) => setJanelaInicio(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="janela-fim">{t("Parar de enviar às (hora)")}</Label>
            <Input
              id="janela-fim"
              type="number"
              min={1}
              max={24}
              value={janelaFim}
              onChange={(e) => setJanelaFim(e.target.value)}
            />
          </div>
        </div>
      </Card>

      {passo === "revisar" && (
        <Card className="space-y-4 p-5" data-passo="revisar">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Revisar")}</h3>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">{t("Nome da campanha")}</dt>
              <dd className="mt-0.5 font-medium">{nome.trim() || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("Enviar por")}</dt>
              <dd className="mt-0.5">{envioEscolhido}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">{t("Público")}</dt>
              <dd className="mt-0.5">{resumoDoPublico.join(" · ") || "—"}</dd>
              {previa.data && (
                <dd className="mt-0.5 text-muted-foreground">
                  {previa.data.elegiveis} {t("podem receber")}
                  {previa.data.excluidos > 0
                    ? ` · ${previa.data.excluidos} ${t("ficam de fora")}`
                    : ""}
                </dd>
              )}
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">{t("Ritmo")}</dt>
              <dd className="mt-0.5">{resumoDoRitmo.join(" · ") || t("O ritmo do número")}</dd>
            </div>
          </dl>
          {!ehEmail && !ehOficial && (
            <PreviaNoCelular texto={texto} remetente={orgAtiva?.name ?? null} />
          )}
          <p className="text-sm text-muted-foreground">
            {t("Isto cria um rascunho. Nada é enviado antes de você preparar a lista e iniciar.")}
          </p>
        </Card>
      )}

      {faltaAqui.length > 0 && (
        <ul className="space-y-1 text-sm text-muted-foreground" data-falta-no-passo="">
          {faltaAqui.map((f) => (
            <li key={f}>{textoDaFalta[f]}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          onClick={() =>
            indiceDoPasso === 0
              ? router.push("/app/campaigns")
              : irPara(PASSOS_DA_CAMPANHA[indiceDoPasso - 1]!)
          }
        >
          {indiceDoPasso === 0 ? t("Cancelar") : t("Voltar")}
        </Button>
        {passo === "revisar" ? (
          <Button disabled={!podeSalvar || criar.isPending} onClick={() => void salvar()}>
            {criar.isPending ? t("Salvando…") : t("Salvar rascunho")}
          </Button>
        ) : (
          <Button
            disabled={faltaAqui.length > 0}
            onClick={() => irPara(PASSOS_DA_CAMPANHA[indiceDoPasso + 1]!)}
          >
            {t("Continuar")}
          </Button>
        )}
      </div>
    </div>
  );
}

function listar(bruto: string): string[] {
  return bruto
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
