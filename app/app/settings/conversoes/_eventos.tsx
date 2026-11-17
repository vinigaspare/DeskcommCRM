"use client";

/**
 * Aba "Eventos para as plataformas" de Configurações › Conversões (Nautilus,
 * Bloco 5 telas, 9922).
 *
 * Uma lista só de regras "quando isto acontece no CRM, mande este evento", no
 * lugar das listas de etapa separadas da Meta e do Google. A compra do negócio
 * ganho e o lead enviado no clique do anúncio de WhatsApp aparecem no topo como
 * regras fixas: têm caminho próprio e não são editadas aqui.
 *
 * A validação é a MESMA do servidor (`regraDeEventoSchema`); conferir aqui só
 * serve para mostrar o erro embaixo do campo antes do clique.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { listarAcoesDeConversaoGoogle } from "@/app/actions/settings/acoesDeConversaoGoogle";
import {
  enviarEventoDeTeste,
  excluirRegraDeEvento,
  salvarRegraDeEvento,
} from "@/app/actions/settings/regrasDeEvento";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import {
  CANAIS,
  EVENTOS_DA_META_NA_CONVERSA,
  EVENTOS_PADRAO_DA_META,
  EVENTOS_PADRAO_DO_TIKTOK,
  GATILHOS,
  PADRAO_DO_NOME_DE_EVENTO,
  regraDeEventoSchema,
  type CanalDaRegra,
  type Gatilho,
  type ModoDeValor,
  type RegraDeEvento,
} from "@/lib/conversoes/regras-de-evento";
import { eventoDaEtapaTemSaida, eventoRecomendadoParaMeta } from "@/lib/conversoes/regras-meta";
import type { AcaoDeConversao } from "@/lib/plataformas-de-anuncio/google/api-google-ads";
import { PencilSimple, Plus, Trash } from "@/lib/ui/icons";

export interface EtapaDoFunil {
  id: string;
  nome: string;
  funil: string;
}

export interface EstadoDasPlataformas {
  meta: { conectada: boolean; modoDeTeste: boolean };
  google: { conectada: boolean };
  tiktok: { conectada: boolean; modoDeTeste: boolean };
}

type Plataforma = "meta" | "google" | "tiktok";
const NOME_PROPRIO = "__nome_proprio__";

interface FormNaTela {
  nome: string;
  gatilho: Gatilho;
  etapaId: string;
  etiqueta: string;
  canal: CanalDaRegra;
  modoDeValor: ModoDeValor;
  valor: string;
  moeda: string;
  metaLigada: boolean;
  metaEscolha: string;
  metaProprio: string;
  googleLigada: boolean;
  googleAcaoId: string;
  googleAcaoNome: string;
  tiktokLigada: boolean;
  tiktokEscolha: string;
  tiktokProprio: string;
  ligada: boolean;
}

const padroesDaMeta: readonly string[] = EVENTOS_PADRAO_DA_META.map((e) => e.valor);
const padroesDoTiktok: readonly string[] = EVENTOS_PADRAO_DO_TIKTOK.map((e) => e.valor);

function vazio(): FormNaTela {
  return {
    nome: "",
    gatilho: "novo_negocio",
    etapaId: "",
    etiqueta: "",
    canal: "todos",
    modoDeValor: "nenhum",
    valor: "",
    moeda: "BRL",
    metaLigada: false,
    metaEscolha: "Lead",
    metaProprio: "",
    googleLigada: false,
    googleAcaoId: "",
    googleAcaoNome: "",
    tiktokLigada: false,
    tiktokEscolha: "Lead",
    tiktokProprio: "",
    ligada: true,
  };
}

function daRegra(r: RegraDeEvento): FormNaTela {
  const meta = r.meta.evento ?? "Lead";
  const tiktok = r.tiktok.evento ?? "Lead";
  return {
    nome: r.nome,
    gatilho: r.gatilho,
    etapaId: r.etapaId ?? "",
    etiqueta: r.etiqueta ?? "",
    canal: r.canal,
    modoDeValor: r.modoDeValor,
    valor: r.valorCentavos ? (r.valorCentavos / 100).toFixed(2).replace(".", ",") : "",
    moeda: r.moeda,
    metaLigada: r.meta.ligada,
    metaEscolha: padroesDaMeta.includes(meta) ? meta : NOME_PROPRIO,
    metaProprio: padroesDaMeta.includes(meta) ? "" : meta,
    googleLigada: r.google.ligada,
    googleAcaoId: r.google.acaoId ?? "",
    googleAcaoNome: r.google.acaoNome ?? "",
    tiktokLigada: r.tiktok.ligada,
    tiktokEscolha: padroesDoTiktok.includes(tiktok) ? tiktok : NOME_PROPRIO,
    tiktokProprio: padroesDoTiktok.includes(tiktok) ? "" : tiktok,
    ligada: r.ligada,
  };
}

/** "1.500,00" ou "1500.5" em centavos; `null` quando não é número positivo. */
function centavos(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, "");
  if (!limpo) return null;
  const normal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

const eventoMeta = (f: FormNaTela) => (f.metaEscolha === NOME_PROPRIO ? f.metaProprio.trim() : f.metaEscolha);
const eventoTiktok = (f: FormNaTela) =>
  f.tiktokEscolha === NOME_PROPRIO ? f.tiktokProprio.trim() : f.tiktokEscolha;

function paraEntrada(f: FormNaTela) {
  return {
    nome: f.nome.trim(),
    gatilho: f.gatilho,
    etapa_id: f.gatilho === "etapa" ? f.etapaId || null : null,
    etiqueta: f.gatilho === "etiqueta" ? f.etiqueta.trim() || null : null,
    canal: f.canal,
    modo_de_valor: f.modoDeValor,
    valor_centavos: f.modoDeValor === "fixo" ? centavos(f.valor) : null,
    moeda: f.moeda.trim() || "BRL",
    meta: { ligada: f.metaLigada, evento: f.metaLigada ? eventoMeta(f) || null : null },
    google: {
      ligada: f.googleLigada,
      acao_id: f.googleLigada ? f.googleAcaoId.trim() || null : null,
      acao_nome: f.googleAcaoNome.trim() || null,
    },
    tiktok: { ligada: f.tiktokLigada, evento: f.tiktokLigada ? eventoTiktok(f) || null : null },
    ligada: f.ligada,
  };
}

type Problemas = Partial<Record<"nome" | "etapa" | "etiqueta" | "valor" | "meta" | "google" | "tiktok" | "plataforma", string>>;

export function EventosParaAsPlataformas({
  regras,
  etapas,
  metaDireta,
  plataformas,
  leadNoCliqueLigado,
}: {
  regras: RegraDeEvento[];
  etapas: EtapaDoFunil[];
  /** Conexão direta da Meta configurada. Sem ela, o evento só sai pelo canal da conversa. */
  metaDireta: boolean;
  plataformas: EstadoDasPlataformas;
  leadNoCliqueLigado: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [form, setForm] = useState<FormNaTela>(vazio);
  const [problemas, setProblemas] = useState<Problemas>({});
  const [acoesGoogle, setAcoesGoogle] = useState<AcaoDeConversao[] | null>(null);
  const [salvando, startSalvar] = useTransition();
  const [testando, startTeste] = useTransition();

  const rotuloDoGatilho: Record<Gatilho, string> = {
    novo_negocio: t("Um contato novo chegou"),
    primeira_resposta: t("A empresa respondeu pela primeira vez"),
    etapa: t("O negócio entrou numa etapa"),
    agendamento_marcado: t("Um agendamento foi marcado"),
    compareceu: t("O cliente compareceu"),
    ganho: t("O negócio foi ganho"),
    perdido: t("O negócio foi perdido"),
    etiqueta: t("Uma etiqueta foi aplicada"),
    automacao: t("Uma automação pediu"),
  };
  const rotuloDoCanal: Record<CanalDaRegra, string> = {
    todos: t("Todos os contatos"),
    whatsapp: t("Só quem chegou pelo WhatsApp"),
    outros: t("Só quem chegou por fora do WhatsApp"),
  };
  const rotuloDoEvento: Record<string, string> = {
    LeadSubmitted: t("Lead enviado"),
    QualifiedLead: t("Lead qualificado"),
    InitiateCheckout: t("Início de compra (orçamento)"),
    AddToCart: t("Adicionou ao carrinho"),
    ViewContent: t("Viu o conteúdo"),
    Lead: t("Lead (cadastro)"),
    Contact: t("Contato"),
    Schedule: t("Agendamento"),
    CompleteRegistration: t("Cadastro concluído"),
    SubmitApplication: t("Inscrição enviada"),
    SubmitForm: t("Formulário enviado"),
    Purchase: t("Compra"),
  };
  const nomeDoEvento = (e: string) => rotuloDoEvento[e] ?? e;

  const etapasPorFunil = useMemo(() => {
    const grupos = new Map<string, EtapaDoFunil[]>();
    for (const e of etapas) grupos.set(e.funil, [...(grupos.get(e.funil) ?? []), e]);
    return [...grupos.entries()];
  }, [etapas]);
  const nomeDaEtapa = (id: string | null) => etapas.find((e) => e.id === id)?.nome ?? t("etapa apagada");

  // Depois da primeira tentativa de salvar, o erro some assim que o campo é
  // arrumado: a conferência roda de novo a cada mudança.
  const muda = (parte: Partial<FormNaTela>) => {
    const novo = { ...form, ...parte };
    setForm(novo);
    if (Object.keys(problemas).length > 0) setProblemas(conferir(novo));
  };

  function abrir(regra: RegraDeEvento | null) {
    setEditando(regra?.id ?? null);
    setForm(regra ? daRegra(regra) : vazio());
    setProblemas({});
    setAberta(true);
    if (plataformas.google.conectada && acoesGoogle === null) {
      void listarAcoesDeConversaoGoogle().then((r) => setAcoesGoogle(r.ok ? r.dados : []));
    }
  }

  function conferir(f: FormNaTela): Problemas {
    const p: Problemas = {};
    if (!f.nome.trim()) p.nome = t("Dê um nome à regra.");
    if (f.gatilho === "etapa" && !f.etapaId) p.etapa = t("Escolha a etapa.");
    if (f.gatilho === "etiqueta" && !f.etiqueta.trim()) p.etiqueta = t("Escreva a etiqueta.");
    if (f.modoDeValor === "fixo" && centavos(f.valor) === null) p.valor = t("Escreva um valor maior que zero.");
    if (f.metaLigada && !PADRAO_DO_NOME_DE_EVENTO.test(eventoMeta(f)))
      p.meta = t("O nome do evento começa com letra e usa só letras, números e sublinhado.");
    if (f.tiktokLigada && !PADRAO_DO_NOME_DE_EVENTO.test(eventoTiktok(f)))
      p.tiktok = t("O nome do evento começa com letra e usa só letras, números e sublinhado.");
    if (f.googleLigada && !/^[0-9]{1,32}$/.test(f.googleAcaoId.trim()))
      p.google = t("Escolha a ação de conversão do Google.");
    if (!f.metaLigada && !f.googleLigada && !f.tiktokLigada)
      p.plataforma = t("Ligue ao menos uma plataforma.");
    return p;
  }

  function salvar() {
    const p = conferir(form);
    setProblemas(p);
    if (Object.keys(p).length > 0) return;
    const entrada = paraEntrada(form);
    if (!regraDeEventoSchema.safeParse(entrada).success) {
      toast.error(t("Confira os campos da regra."));
      return;
    }
    startSalvar(async () => {
      const r = await salvarRegraDeEvento(editando, entrada);
      if (r.ok) {
        toast.success(t("Regra salva."));
        setAberta(false);
        router.refresh();
        return;
      }
      toast.error(
        r.error === "etapa_invalida"
          ? t("Essa etapa não existe mais ou já é de ganho ou perda.")
          : r.error === "mfa_required"
            ? t("Confirme a verificação em duas etapas para salvar.")
            : t("Não consegui salvar a regra agora. Tente de novo."),
      );
    });
  }

  function alternar(regra: RegraDeEvento, ligada: boolean) {
    startSalvar(async () => {
      const f = { ...daRegra(regra), ligada };
      const r = await salvarRegraDeEvento(regra.id, paraEntrada(f));
      if (!r.ok) toast.error(t("Não consegui mudar a regra agora. Tente de novo."));
      router.refresh();
    });
  }

  function excluir(regra: RegraDeEvento) {
    if (!window.confirm(t("Excluir esta regra? O que ela já enviou continua no Histórico."))) return;
    startSalvar(async () => {
      const r = await excluirRegraDeEvento(regra.id);
      if (r.ok) toast.success(t("Regra excluída."));
      else toast.error(t("Não consegui excluir a regra agora. Tente de novo."));
      router.refresh();
    });
  }

  function testar(plataforma: Plataforma) {
    startTeste(async () => {
      const r = await enviarEventoDeTeste({
        plataforma: plataforma === "meta" ? "meta_ads" : plataforma === "google" ? "google_ads" : "tiktok_ads",
      });
      if (r.ok) {
        toast.success(
          r.mensagem === "conexao_google_ok"
            ? t("A conexão com o Google está funcionando.")
            : t("Evento de teste enviado. Confira em Eventos de teste, no gerenciador da plataforma."),
        );
        return;
      }
      const motivo: Record<string, string> = {
        sem_conexao: t("A plataforma não está conectada. Preencha a conexão na aba Configuração."),
        sem_codigo_de_teste: t(
          "Preencha o código de teste na conexão da plataforma. Sem ele, o teste contaria como evento de verdade.",
        ),
        sem_transporte: t("O envio para esta plataforma ainda não está disponível."),
        recusado: t("A plataforma recusou o teste."),
        mfa_required: t("Confirme a verificação em duas etapas para testar."),
      };
      toast.error([motivo[r.error] ?? t("Não consegui fazer o teste agora."), r.detalhe].filter(Boolean).join(" "));
    });
  }

  const cartao = (plataforma: Plataforma, nome: string, conectada: boolean, teste?: boolean) => (
    <div key={plataforma} className="flex flex-col gap-2 rounded-xl bg-surface p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-text">{nome}</span>
        <Badge variant={conectada ? "default" : "secondary"}>{conectada ? t("Conectada") : t("Não conectada")}</Badge>
      </div>
      {teste ? <span className="text-xs text-warning-fg">{t("Modo de teste ligado")}</span> : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!conectada || testando}
        onClick={() => testar(plataforma)}
      >
        {plataforma === "google" ? t("Conferir a conexão") : t("Enviar um teste")}
      </Button>
    </div>
  );

  const metaSoSite = form.metaLigada && !EVENTOS_DA_META_NA_CONVERSA.includes(eventoMeta(form));
  // #2457: sem conexão direta, o evento só sai pelo canal da conversa, que
  // repassa poucos nomes. Avisar no ato, e não dias depois no Histórico.
  const metaSemSaida =
    form.metaLigada && eventoMeta(form) !== "" && !eventoDaEtapaTemSaida(eventoMeta(form), metaDireta);

  return (
    <section className="flex max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="ds-titulo-de-cartao text-foreground">{t("Eventos para as plataformas")}</h2>
        <p className="text-sm text-text-muted">
          {t(
            "Quando algo acontece no CRM, o evento vai para a plataforma de onde o contato veio. É assim que a Meta, o Google e o TikTok aprendem quem vira cliente.",
          )}
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        {cartao("meta", "Meta", plataformas.meta.conectada, plataformas.meta.modoDeTeste)}
        {cartao("google", "Google", plataformas.google.conectada)}
        {cartao("tiktok", "TikTok", plataformas.tiktok.conectada, plataformas.tiktok.modoDeTeste)}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-text">{t("Sempre enviados")}</h3>
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-sm">
          <li className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm text-text">
              {t("O negócio foi ganho")}: <strong className="font-medium">{t("Compra")}</strong>
            </span>
            <span className="text-xs text-text-muted">{t("Com o valor do negócio, para a plataforma conectada.")}</span>
          </li>
          <li className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm text-text">
              {t("Clique no anúncio de WhatsApp")}: <strong className="font-medium">{t("Lead enviado")}</strong>
            </span>
            <span className="text-xs text-text-muted">
              {leadNoCliqueLigado ? t("Ligado") : t("Desligado. Ligue na aba Configuração.")}
            </span>
          </li>
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-text">{t("Suas regras")}</h3>
          <Button type="button" size="sm" onClick={() => abrir(null)}>
            <Plus aria-hidden className="size-4" />
            {t("Nova regra")}
          </Button>
        </div>
        {regras.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-sm text-text-muted">
            {t(
              "Nenhuma regra ainda. Crie uma para mandar, por exemplo, o agendamento marcado como evento de Agendamento.",
            )}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-sm">
            {regras.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium text-text">{r.nome}</span>
                  <span className="text-sm text-text-muted">
                    {rotuloDoGatilho[r.gatilho]}
                    {r.gatilho === "etapa" ? `: ${nomeDaEtapa(r.etapaId)}` : ""}
                    {r.gatilho === "etiqueta" ? `: ${r.etiqueta ?? ""}` : ""}
                    {r.canal !== "todos" ? `. ${rotuloDoCanal[r.canal]}` : ""}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {r.meta.ligada && r.meta.evento ? (
                      <Badge variant="outline">Meta: {nomeDoEvento(r.meta.evento)}</Badge>
                    ) : null}
                    {r.google.ligada ? (
                      <Badge variant="outline">Google: {r.google.acaoNome ?? r.google.acaoId}</Badge>
                    ) : null}
                    {r.tiktok.ligada && r.tiktok.evento ? (
                      <Badge variant="outline">TikTok: {nomeDoEvento(r.tiktok.evento)}</Badge>
                    ) : null}
                    {r.modoDeValor === "fixo" && r.valorCentavos ? (
                      <Badge variant="secondary">
                        {t("Valor")}: {(r.valorCentavos / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}{" "}
                        {r.moeda}
                      </Badge>
                    ) : r.modoDeValor === "negocio" ? (
                      <Badge variant="secondary">{t("Com o valor do negócio")}</Badge>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Switch
                    checked={r.ligada}
                    disabled={salvando}
                    onCheckedChange={(v) => alternar(r, v)}
                    aria-label={`${t("Ligar")} ${r.nome}`}
                  />
                  <Button type="button" variant="ghost" size="sm" onClick={() => abrir(r)} aria-label={`${t("Editar")} ${r.nome}`}>
                    <PencilSimple aria-hidden className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={salvando}
                    onClick={() => excluir(r)}
                    aria-label={`${t("Excluir")} ${r.nome}`}
                  >
                    <Trash aria-hidden className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Sheet open={aberta} onOpenChange={setAberta}>
        <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
          <SheetHeader className="border-b border-border p-5">
            <SheetTitle>{editando ? t("Editar regra") : t("Nova regra")}</SheetTitle>
            <SheetDescription>
              {t("Escolha o que acontece no CRM e o evento que cada plataforma recebe.")}
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-col gap-5 p-5">
            <Field label={t("Nome da regra")} error={problemas.nome} required>
              <Input value={form.nome} maxLength={100} onChange={(e) => muda({ nome: e.target.value })} />
            </Field>

            <Field label={t("Quando")} required>
              <Select value={form.gatilho} onValueChange={(v) => muda({ gatilho: v as Gatilho })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GATILHOS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {rotuloDoGatilho[g]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {form.gatilho === "etapa" ? (
              <Field label={t("Etapa")} error={problemas.etapa} required>
                <Select
                  value={form.etapaId}
                  onValueChange={(v) => {
                    // Regra nova com o evento ainda no padrão: sugere pelo nome da
                    // etapa (o "recomendado" das regras antigas, #2890). Só sugere.
                    const sugerido =
                      !editando && form.metaEscolha === "Lead"
                        ? eventoRecomendadoParaMeta(etapas.find((e) => e.id === v)?.nome ?? "", metaDireta)
                        : null;
                    muda({ etapaId: v, ...(sugerido ? { metaEscolha: sugerido } : {}) });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Escolha a etapa")} />
                  </SelectTrigger>
                  <SelectContent>
                    {etapasPorFunil.map(([funil, lista]) => (
                      <SelectGroup key={funil}>
                        <SelectLabel>{funil}</SelectLabel>
                        {lista.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.nome}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {form.gatilho === "etiqueta" ? (
              <Field label={t("Etiqueta")} error={problemas.etiqueta} required>
                <Input value={form.etiqueta} maxLength={100} onChange={(e) => muda({ etiqueta: e.target.value })} />
              </Field>
            ) : null}

            {form.gatilho === "automacao" ? (
              <p className="rounded-md bg-info-bg p-3 text-xs text-info-fg">
                {t(
                  "Depois de salvar, escolha esta regra na ação Mandar evento para as plataformas, dentro da automação.",
                )}
              </p>
            ) : null}

            <Field label={t("Para quem")}>
              <Select value={form.canal} onValueChange={(v) => muda({ canal: v as CanalDaRegra })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CANAIS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {rotuloDoCanal[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium text-text">{t("Valor")}</legend>
              <RadioGroup
                value={form.modoDeValor}
                onValueChange={(v) => muda({ modoDeValor: v as ModoDeValor })}
                aria-label={t("Valor")}
              >
                <RadioGroupItem value="nenhum" label={t("Sem valor")} />
                <RadioGroupItem value="negocio" label={t("O valor do negócio")} description={t("Se o negócio não tiver valor, o evento sai sem valor.")} />
                <RadioGroupItem value="fixo" label={t("Um valor fixo")} />
              </RadioGroup>
              {form.modoDeValor === "fixo" ? (
                <div className="grid grid-cols-[1fr_6rem] gap-2">
                  <Field label={t("Valor")} error={problemas.valor} required>
                    <Input inputMode="decimal" value={form.valor} onChange={(e) => muda({ valor: e.target.value })} />
                  </Field>
                  <Field label={t("Moeda")}>
                    <Input value={form.moeda} maxLength={3} onChange={(e) => muda({ moeda: e.target.value.toUpperCase() })} />
                  </Field>
                </div>
              ) : null}
            </fieldset>

            <div className="flex flex-col gap-3">
              <span className="text-sm font-medium text-text">{t("Plataformas")}</span>
              {problemas.plataforma ? (
                <p role="alert" className="text-xs text-error-fg">
                  {problemas.plataforma}
                </p>
              ) : null}

              <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
                <label className="flex items-center justify-between gap-3 text-sm font-medium text-text">
                  Meta
                  <Switch checked={form.metaLigada} onCheckedChange={(v) => muda({ metaLigada: v })} />
                </label>
                {form.metaLigada ? (
                  <>
                    <Field label={t("Evento")} error={problemas.meta}>
                      <Select value={form.metaEscolha} onValueChange={(v) => muda({ metaEscolha: v })}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {EVENTOS_PADRAO_DA_META.map((e) => (
                            <SelectItem key={e.valor} value={e.valor}>
                              {nomeDoEvento(e.valor)}
                            </SelectItem>
                          ))}
                          <SelectItem value={NOME_PROPRIO}>{t("Evento com nome próprio")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    {form.metaEscolha === NOME_PROPRIO ? (
                      <Field label={t("Nome do evento")} hint={t("Letras, números e sublinhado, começando com letra.")}>
                        <Input value={form.metaProprio} maxLength={50} onChange={(e) => muda({ metaProprio: e.target.value })} />
                      </Field>
                    ) : null}
                    {metaSemSaida ? (
                      <p role="status" className="text-xs text-warning-fg">
                        {t(
                          "Sem a conexão direta da Meta, este evento não tem por onde sair: o canal da conversa só repassa Lead enviado, Início de compra e Adicionou ao carrinho. Escolha um desses ou preencha a conexão direta na aba Configuração.",
                        )}
                      </p>
                    ) : null}
                    {metaSoSite ? (
                      <p className="text-xs text-warning-fg">
                        {t(
                          "Este evento vale só para quem veio do site ou de formulário. Para quem veio do anúncio de WhatsApp, a Meta aceita só os eventos de conversa.",
                        )}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
                <label className="flex items-center justify-between gap-3 text-sm font-medium text-text">
                  Google
                  <Switch checked={form.googleLigada} onCheckedChange={(v) => muda({ googleLigada: v })} />
                </label>
                {form.googleLigada ? (
                  acoesGoogle && acoesGoogle.length > 0 ? (
                    <Field label={t("Ação de conversão")} error={problemas.google}>
                      <Select
                        value={form.googleAcaoId}
                        onValueChange={(v) =>
                          muda({ googleAcaoId: v, googleAcaoNome: acoesGoogle.find((a) => a.id === v)?.nome ?? "" })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={t("Escolha a ação")} />
                        </SelectTrigger>
                        <SelectContent>
                          {acoesGoogle.map((a) => (
                            <SelectItem key={a.id} value={a.id}>
                              {a.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  ) : (
                    <Field
                      label={t("Código da ação de conversão")}
                      error={problemas.google}
                      hint={t("O número da ação, em Metas › Conversões, no Google Ads.")}
                    >
                      <Input
                        inputMode="numeric"
                        value={form.googleAcaoId}
                        onChange={(e) => muda({ googleAcaoId: e.target.value.replace(/\D/g, "") })}
                      />
                    </Field>
                  )
                ) : null}
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
                <label className="flex items-center justify-between gap-3 text-sm font-medium text-text">
                  TikTok
                  <Switch checked={form.tiktokLigada} onCheckedChange={(v) => muda({ tiktokLigada: v })} />
                </label>
                {form.tiktokLigada ? (
                  <>
                    <Field label={t("Evento")} error={problemas.tiktok}>
                      <Select value={form.tiktokEscolha} onValueChange={(v) => muda({ tiktokEscolha: v })}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {EVENTOS_PADRAO_DO_TIKTOK.map((e) => (
                            <SelectItem key={e.valor} value={e.valor}>
                              {nomeDoEvento(e.valor)}
                            </SelectItem>
                          ))}
                          <SelectItem value={NOME_PROPRIO}>{t("Evento com nome próprio")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    {form.tiktokEscolha === NOME_PROPRIO ? (
                      <Field label={t("Nome do evento")} hint={t("Letras, números e sublinhado, começando com letra.")}>
                        <Input value={form.tiktokProprio} maxLength={50} onChange={(e) => muda({ tiktokProprio: e.target.value })} />
                      </Field>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 text-sm font-medium text-text">
              {t("Regra ligada")}
              <Switch checked={form.ligada} onCheckedChange={(v) => muda({ ligada: v })} />
            </label>
          </div>

          <SheetFooter className="mt-auto border-t border-border p-5">
            <Button type="button" variant="outline" onClick={() => setAberta(false)}>
              {t("Cancelar")}
            </Button>
            <Button type="button" onClick={salvar} disabled={salvando}>
              {salvando ? t("Salvando...") : t("Salvar regra")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  );
}
