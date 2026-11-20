"use client";
/**
 * NAUTILUS (6.6, parte 2): a tela das campanhas de ligação da IA.
 *
 * À esquerda, a lista das campanhas. À direita, a campanha escolhida: iniciar
 * ou pausar, o andamento, o relatório da rodada e cada contato com o resultado
 * e o link para a conversa na íntegra em Chamadas. "Nova campanha", no
 * cabeçalho da casca, abre o formulário no lugar do detalhe.
 *
 * O título da tela e as abas são da casca (base E, Etapa 4).
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty/EmptyState";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListaAgrupada, LinhaDaLista } from "@/components/ui/lista-agrupada";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { PhoneOutgoing, Plus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { nomeDoContato, rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { lerListaColada } from "@/lib/voice/campanhas/lista-colada";
import {
  ROTULO_DO_MOTIVO,
  ROTULO_DO_RESULTADO,
  type MotivoDaLigacao,
  type ResultadoDaLigacao,
} from "@/lib/voice/ligacao-ia/missao";

/** Ids dos campos de repetição, fora do JSX para não serem lidos como texto de tela. */
const ID_DA_REPETICAO = {
  naoAtendeu: "campanha-rep-nao-atendeu",
  falhou: "campanha-rep-falhou",
  remarcar: "campanha-rep-remarcar",
} as const;

export interface FunilParaEscolher {
  id: string;
  nome: string;
  etapas: Array<{ id: string; nome: string }>;
}

interface Campanha {
  id: string;
  nome: string;
  motivo: MotivoDaLigacao;
  situacao: "rascunho" | "rodando" | "pausada" | "concluida";
  simultaneas: number;
  tentativas_max: number;
  intervalo_minutos: number;
  criada_em: string;
}

interface Detalhe {
  campanha: Campanha;
  relatorio: {
    notaMedia: number | null;
    nps: { nps: number; media: number; respostas: number } | null;
    total: number;
    porSituacao: Record<string, number>;
    porResultado: Record<string, number>;
  };
  contatos: Array<{
    id: string;
    situacao: string;
    tentativas: number;
    resultado: string | null;
    ultima_ligacao_id: string | null;
    contacts: {
      name: string | null;
      display_name: string | null;
      phone_number: string | null;
    } | null;
    crm_leads: { title: string | null } | null;
  }>;
}

const MOTIVOS_DA_CAMPANHA: MotivoDaLigacao[] = [
  "validar_numero",
  "qualificar",
  "retomar",
  "cobrar",
  "pesquisa_nps",
];

/** Modelos prontos (como os cenários da 3C): preenchem o formulário, que continua editável. */
const MODELOS: Array<{
  id: string;
  rotulo: string;
  motivo: MotivoDaLigacao;
  instrucoes: string;
  naoAtendeu: string;
  tentativas: string;
}> = [
  {
    id: "validar",
    rotulo: "Validar uma lista de prospecção",
    motivo: "validar_numero",
    instrucoes: "",
    naoAtendeu: "240",
    tentativas: "3",
  },
  {
    id: "qualificar",
    rotulo: "Qualificar quem chegou pelo site",
    motivo: "qualificar",
    instrucoes: "",
    naoAtendeu: "120",
    tentativas: "3",
  },
  {
    id: "reativar",
    rotulo: "Reativar quem sumiu",
    motivo: "retomar",
    instrucoes:
      "Se a pessoa ainda tiver interesse, ofereça uma avaliação sem custo e diga que alguém da equipe confirma o horário.",
    naoAtendeu: "1440",
    tentativas: "2",
  },
  {
    id: "cobrar",
    rotulo: "Lembrar parcelas em atraso",
    motivo: "cobrar",
    instrucoes:
      "Pode oferecer pagar em até 3 vezes sem juros, com a primeira parcela em até 7 dias. Não ofereça desconto.",
    naoAtendeu: "240",
    tentativas: "3",
  },
  {
    id: "nps",
    rotulo: "Pesquisa de satisfação",
    motivo: "pesquisa_nps",
    instrucoes: "",
    naoAtendeu: "1440",
    tentativas: "2",
  },
];

const ROTULO_DA_SITUACAO: Record<string, string> = {
  rascunho: "Rascunho",
  rodando: "Rodando",
  pausada: "Pausada",
  concluida: "Concluída",
  pendente: "Na fila",
  em_ligacao: "Em ligação",
  concluido: "Concluído",
  esgotado: "Sem resposta",
  recusado: "Não ligou",
};

const TOM_DA_SITUACAO: Record<string, "neutral" | "info" | "success" | "warning"> = {
  rascunho: "neutral",
  rodando: "info",
  pausada: "warning",
  concluida: "success",
};

/** O seletor nativo no desenho dos campos da base E, com altura de dedo no celular. */
const CLASSE_DO_SELETOR =
  "h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-foreground md:text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:h-9";

function rotuloDoResultado(r: string | null): string {
  if (!r) return "—";
  return (ROTULO_DO_RESULTADO as Record<string, string>)[r] ?? r;
}

export function CampanhasDeLigacao({ funis }: { funis: FunilParaEscolher[] }) {
  const t = useT();
  const queryClient = useQueryClient();
  // `?campanha=<id>` abre a campanha: o cartão de campanhas de Chamadas aponta para cá.
  const [escolhida, setEscolhida] = useState<string | null>(useSearchParams().get("campanha"));
  // O formulário de campanha nova ocupa o lugar do detalhe, pelo botão do cabeçalho.
  const [nova, setNova] = useState(false);
  const [nome, setNome] = useState("");
  const [motivo, setMotivo] = useState<MotivoDaLigacao>("validar_numero");
  const [funilId, setFunilId] = useState(funis[0]?.id ?? "");
  const [etapaId, setEtapaId] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [simultaneas, setSimultaneas] = useState("5");
  const [tentativas, setTentativas] = useState("3");
  const [lista, setLista] = useState("");
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [repNaoAtendeu, setRepNaoAtendeu] = useState("120");
  const [repFalhou, setRepFalhou] = useState("30");
  const [repRemarcar, setRepRemarcar] = useState("0");
  const [instrucoes, setInstrucoes] = useState("");
  const [criando, startCriar] = useTransition();
  const [mudando, startMudar] = useTransition();

  const {
    data: campanhas = [],
    isLoading: carregandoALista,
    isError: falhouALista,
    refetch: recarregarALista,
  } = useQuery({
    queryKey: ["campanhas-de-ligacao"],
    queryFn: async () =>
      (await apiClient.get<{ data: Campanha[] }>("/api/v1/ligacao-ia/campanhas")).data,
    refetchInterval: 15_000,
  });
  const { data: detalhe, isError: falhouODetalhe } = useQuery({
    queryKey: ["campanha-de-ligacao", escolhida],
    enabled: Boolean(escolhida),
    queryFn: async () =>
      (await apiClient.get<{ data: Detalhe }>(`/api/v1/ligacao-ia/campanhas/${escolhida}`)).data,
    refetchInterval: 10_000,
  });

  const funil = funis.find((f) => f.id === funilId);

  function criar() {
    startCriar(async () => {
      try {
        const linhas = lerListaColada(lista);
        const publico =
          linhas.length > 0
            ? { pipeline_id: funilId }
            : etiqueta.trim()
              ? { etiqueta: etiqueta.trim(), ...(funilId ? { pipeline_id: funilId } : {}) }
              : { pipeline_id: funilId, ...(etapaId ? { stage_id: etapaId } : {}) };
        const repeticao: Record<string, number> = {};
        if (Number(repNaoAtendeu) > 0) repeticao.nao_atendeu = Number(repNaoAtendeu);
        if (Number(repFalhou) > 0) repeticao.falhou = Number(repFalhou);
        if (Number(repRemarcar) > 0) repeticao.remarcar = Number(repRemarcar);
        const janela =
          inicio && fim ? { dias: [0, 1, 2, 3, 4, 5, 6], inicio, fim, pausas: [] } : null;
        const r = await apiClient.post<{ data: { id: string; contatos: number } }>(
          "/api/v1/ligacao-ia/campanhas",
          {
            nome: nome.trim(),
            motivo,
            publico,
            simultaneas: Number(simultaneas),
            tentativas_max: Number(tentativas),
            repeticao,
            janela,
            ...(instrucoes.trim() ? { instrucoes: instrucoes.trim() } : {}),
            ...(linhas.length > 0 ? { lista: linhas } : {}),
          },
        );
        toast.success(
          t("Campanha criada com {n} contatos.").replace("{n}", String(r.data.contatos)),
        );
        setNome("");
        setLista("");
        setNova(false);
        setEscolhida(r.data.id);
        await queryClient.invalidateQueries({ queryKey: ["campanhas-de-ligacao"] });
      } catch (err) {
        showApiError(err);
      }
    });
  }

  function mudar(acao: "iniciar" | "pausar") {
    if (!escolhida) return;
    startMudar(async () => {
      try {
        await apiClient.patch(`/api/v1/ligacao-ia/campanhas/${escolhida}`, { acao });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["campanhas-de-ligacao"] }),
          queryClient.invalidateQueries({ queryKey: ["campanha-de-ligacao", escolhida] }),
        ]);
      } catch (err) {
        showApiError(err);
      }
    });
  }

  const podeCriar =
    nome.trim().length > 0 &&
    (Boolean(funilId) || etiqueta.trim().length > 0) &&
    Boolean(inicio) === Boolean(fim) &&
    !criando;

  const semNenhumaCampanha = !carregandoALista && !falhouALista && campanhas.length === 0 && !nova;

  const encerrados = detalhe
    ? (detalhe.relatorio.porSituacao.concluido ?? 0) +
      (detalhe.relatorio.porSituacao.esgotado ?? 0) +
      (detalhe.relatorio.porSituacao.recusado ?? 0)
    : 0;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] min-w-0 flex-col gap-4">
      {/* O botão principal da tela, no cabeçalho da casca. */}
      <NoCabecalho>
        <Button type="button" onClick={() => setNova(true)} className="max-md:w-11 max-md:px-0">
          <Plus weight="bold" aria-hidden />{" "}
          <span className="max-md:sr-only">{t("Nova campanha")}</span>
        </Button>
      </NoCabecalho>

      {/* Sem o "‹ Ver as chamadas" que ficava aqui (revisão de 19/11/2026): o
          caminho "Mais › Campanhas de ligação" do cabeçalho já é a volta, e os
          dois links empilhados apontavam para pais diferentes. */}

      <header className="min-w-0">
        {/* No celular o caminho do cabeçalho já diz o nome da tela: o h2 fica
            só para o leitor de tela (o "‹ Ver as chamadas" já saiu). */}
        <h2 className="ds-titulo-de-cartao text-foreground max-md:sr-only">
          {t("Campanhas de ligação")}
        </h2>
        <p className="mt-1 max-w-3xl text-[15px] leading-snug text-muted-foreground max-md:mt-0 lg:text-sm">
          {t(
            "A IA liga para os negócios escolhidos, algumas ligações ao mesmo tempo, no horário de ligação da empresa. Quem não atende recebe outra tentativa depois do intervalo.",
          )}
        </p>
      </header>

      {/* Sem campanha nenhuma e sem formulário aberto, a grade vira uma coluna
          só: o vazio ocupava um cartão de 352px na coluna da esquerda, com o
          resto da tela em branco e nenhum botão (revisão de 19/11/2026). */}
      <div
        className={cn(
          "grid min-w-0 items-start gap-4",
          !semNenhumaCampanha && "lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]",
        )}
      >
        {falhouALista ? (
          <Card role="alert" className="p-5 text-center">
            <p className="text-[15px] font-semibold text-foreground lg:text-sm">
              {t("Não foi possível carregar as campanhas.")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void recarregarALista()}
            >
              {t("Tentar de novo")}
            </Button>
          </Card>
        ) : (
          <ListaAgrupada
            aria-label={t("Campanhas de ligação")}
            // No celular o formulário ocupa a tela: a lista volta ao cancelar ou criar.
            className={cn(nova && "max-lg:hidden")}
            carregando={carregandoALista}
            vazio={
              <EmptyState
                icon={PhoneOutgoing}
                headline="Nenhuma campanha ainda."
                subcopy="Crie a primeira: escolha quem a IA vai ligar e o motivo da ligação."
                // Secundário: o principal ("Nova campanha") está no cabeçalho.
                // Com o formulário aberto ao lado, o botão seria repetido.
                secondary={
                  nova ? undefined : { label: t("Criar campanha"), onClick: () => setNova(true) }
                }
              />
            }
          >
            {campanhas.map((c) => (
              <LinhaDaLista
                key={c.id}
                titulo={c.nome}
                descricao={t(ROTULO_DO_MOTIVO[c.motivo])}
                fim={
                  <Badge variant={TOM_DA_SITUACAO[c.situacao] ?? "neutral"}>
                    {t(ROTULO_DA_SITUACAO[c.situacao] ?? c.situacao)}
                  </Badge>
                }
                selecionada={!nova && escolhida === c.id}
                onClick={() => {
                  setEscolhida(c.id);
                  setNova(false);
                }}
              />
            ))}
          </ListaAgrupada>
        )}

        {nova ? (
          <Card
            className="grid min-w-0 gap-4 p-5 sm:p-6 md:grid-cols-2"
            data-testid="nova-campanha"
          >
            <h3 className="ds-titulo-de-cartao text-foreground md:col-span-2">
              {t("Nova campanha")}
            </h3>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-modelo">{t("Começar de um modelo (opcional)")}</Label>
              <select
                id="campanha-modelo"
                className={CLASSE_DO_SELETOR}
                defaultValue=""
                onChange={(e) => {
                  const m = MODELOS.find((x) => x.id === e.target.value);
                  if (!m) return;
                  setMotivo(m.motivo);
                  setInstrucoes(m.instrucoes);
                  setRepNaoAtendeu(m.naoAtendeu);
                  setTentativas(m.tentativas);
                  if (!nome.trim()) setNome(t(m.rotulo));
                }}
              >
                <option value="">{t("Sem modelo")}</option>
                {MODELOS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {t(m.rotulo)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-nome">{t("Nome")}</Label>
              <Input
                id="campanha-nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder={t("Ex.: validar a lista de clínicas de Caxias")}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-motivo">{t("Motivo")}</Label>
              <select
                id="campanha-motivo"
                className={CLASSE_DO_SELETOR}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value as MotivoDaLigacao)}
              >
                {MOTIVOS_DA_CAMPANHA.map((m) => (
                  <option key={m} value={m}>
                    {t(ROTULO_DO_MOTIVO[m])}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="campanha-instrucoes">
                {t("Recado da equipe para a IA (opcional)")}
              </Label>
              <Textarea
                id="campanha-instrucoes"
                className="min-h-16"
                value={instrucoes}
                onChange={(e) => setInstrucoes(e.target.value)}
                placeholder={t("O que a IA pode oferecer e o que não pode dizer.")}
              />
              {motivo === "cobrar" && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Cobrança segue o Código de Defesa do Consumidor: a IA só fala com o titular, não ameaça e só oferece o que estiver aqui. Confira as regras com o seu jurídico antes de usar.",
                  )}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-funil">{t("Funil")}</Label>
              <select
                id="campanha-funil"
                className={CLASSE_DO_SELETOR}
                value={funilId}
                onChange={(e) => {
                  setFunilId(e.target.value);
                  setEtapaId("");
                }}
              >
                {funis.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-etapa">{t("Etapa (opcional)")}</Label>
              <select
                id="campanha-etapa"
                className={CLASSE_DO_SELETOR}
                value={etapaId}
                onChange={(e) => setEtapaId(e.target.value)}
              >
                <option value="">{t("Todas as etapas")}</option>
                {(funil?.etapas ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-etiqueta">{t("Ou só quem tem a etiqueta (opcional)")}</Label>
              <Input
                id="campanha-etiqueta"
                value={etiqueta}
                onChange={(e) => setEtiqueta(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="campanha-lista">
                {t("Ou cole a lista da planilha (nome; telefone por linha)")}
              </Label>
              <Textarea
                id="campanha-lista"
                className="min-h-20"
                value={lista}
                onChange={(e) => setLista(e.target.value)}
                placeholder={"Renan; (54) 99999-0000"}
              />
              {lista.trim() && (
                <p className="text-xs text-muted-foreground">
                  {t("{n} contatos na lista. Entram como negócios no funil escolhido.").replace(
                    "{n}",
                    String(lerListaColada(lista).length),
                  )}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-inicio">{t("Liga a partir de (opcional)")}</Label>
                <Input
                  id="campanha-inicio"
                  type="time"
                  value={inicio}
                  onChange={(e) => setInicio(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-fim">{t("Até")}</Label>
                <Input
                  id="campanha-fim"
                  type="time"
                  value={fim}
                  onChange={(e) => setFim(e.target.value)}
                />
              </div>
            </div>
            <fieldset className="flex flex-col gap-2 rounded-lg bg-surface-elevated/60 p-3 md:col-span-2">
              <legend className="float-left mb-2 w-full text-[13px] text-muted-foreground">
                {t("Tentar de novo em quantos minutos (0 = não tentar)")}
              </legend>
              {[
                {
                  id: ID_DA_REPETICAO.naoAtendeu,
                  rotulo: t("Não atendeu ou caixa postal"),
                  valor: repNaoAtendeu,
                  mudar: setRepNaoAtendeu,
                },
                {
                  id: ID_DA_REPETICAO.falhou,
                  rotulo: t("Falhou ao ligar"),
                  valor: repFalhou,
                  mudar: setRepFalhou,
                },
                {
                  id: ID_DA_REPETICAO.remarcar,
                  rotulo: t("Pediu para ligar depois"),
                  valor: repRemarcar,
                  mudar: setRepRemarcar,
                },
              ].map(({ id, rotulo, valor, mudar }) => (
                <div key={id} className="flex items-center justify-between gap-3">
                  <Label htmlFor={id} className="text-sm font-normal">
                    {rotulo}
                  </Label>
                  <Input
                    id={id}
                    type="number"
                    min={0}
                    max={10080}
                    className="w-24"
                    value={valor}
                    onChange={(e) => mudar(e.target.value)}
                  />
                </div>
              ))}
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-simultaneas">{t("Ao mesmo tempo")}</Label>
                <Input
                  id="campanha-simultaneas"
                  type="number"
                  min={1}
                  max={10}
                  value={simultaneas}
                  onChange={(e) => setSimultaneas(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-tentativas">{t("Tentativas")}</Label>
                <Input
                  id="campanha-tentativas"
                  type="number"
                  min={1}
                  max={5}
                  value={tentativas}
                  onChange={(e) => setTentativas(e.target.value)}
                />
              </div>
            </div>
            <p className="text-[13px] leading-snug text-muted-foreground md:col-span-2">
              {t(
                "Entram os negócios abertos de agora. A campanha nasce parada: confira e clique em Iniciar.",
              )}
            </p>
            <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setNova(false)}>
                {t("Cancelar")}
              </Button>
              <Button onClick={criar} disabled={!podeCriar} carregando={criando}>
                {criando ? t("Criando…") : t("Criar campanha")}
              </Button>
            </div>
          </Card>
        ) : !escolhida || (falhouODetalhe && !detalhe) ? (
          // Sem campanha nenhuma, o vazio da lista já diz o que fazer.
          campanhas.length > 0 ? (
            <Card className="p-5 sm:p-6">
              <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
                {t("Escolha uma campanha para ver o andamento.")}
              </p>
            </Card>
          ) : null
        ) : !detalhe ? (
          // O esqueleto tem o formato do que chega: cabeçalho, números e tabela.
          <Card className="space-y-4 p-5 sm:p-6" aria-busy>
            <Skeleton className="h-12 w-2/3 rounded-lg" />
            <Skeleton className="h-2.5 w-full rounded-full" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[72px] w-full rounded-lg" />
              ))}
            </div>
            <Skeleton className="h-48 w-full rounded-lg" />
          </Card>
        ) : (
          <Card className="flex min-w-0 flex-col gap-4 p-5 sm:p-6" data-testid="campanha-aberta">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="ds-titulo-de-cartao break-words text-foreground">
                  {detalhe.campanha.nome}
                </h3>
                <p className="mt-0.5 text-[15px] leading-snug text-muted-foreground lg:text-sm">
                  {t(ROTULO_DO_MOTIVO[detalhe.campanha.motivo])} ·{" "}
                  {t("{n} ao mesmo tempo").replace("{n}", String(detalhe.campanha.simultaneas))} ·{" "}
                  {t("até {n} tentativas").replace("{n}", String(detalhe.campanha.tentativas_max))}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Badge variant={TOM_DA_SITUACAO[detalhe.campanha.situacao] ?? "neutral"}>
                  {t(ROTULO_DA_SITUACAO[detalhe.campanha.situacao] ?? detalhe.campanha.situacao)}
                </Badge>
                {detalhe.campanha.situacao === "rodando" ? (
                  <Button variant="outline" onClick={() => mudar("pausar")} disabled={mudando}>
                    {t("Pausar")}
                  </Button>
                ) : detalhe.campanha.situacao !== "concluida" ? (
                  <Button
                    onClick={() => mudar("iniciar")}
                    disabled={mudando || detalhe.relatorio.total === 0}
                  >
                    {t("Iniciar")}
                  </Button>
                ) : null}
              </div>
            </div>

            {detalhe.relatorio.total > 0 ? (
              <div className="space-y-1.5">
                <BarraDeProgresso
                  valor={encerrados}
                  maximo={detalhe.relatorio.total}
                  rotulo={t("Andamento da campanha")}
                />
                <p className="text-[13px] text-muted-foreground tabular-nums">
                  {t("{n} de {total} feitas")
                    .replace("{n}", String(encerrados))
                    .replace("{total}", String(detalhe.relatorio.total))}
                </p>
              </div>
            ) : null}

            <div
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              role="list"
              aria-label={t("Relatório da rodada")}
            >
              {[
                [t("Contatos"), detalhe.relatorio.total],
                [t("Na fila"), detalhe.relatorio.porSituacao.pendente ?? 0],
                [t("Em ligação"), detalhe.relatorio.porSituacao.em_ligacao ?? 0],
                [t("Encerrados"), encerrados],
                ...(detalhe.relatorio.notaMedia != null
                  ? [[t("Nota média"), detalhe.relatorio.notaMedia] as const]
                  : []),
                ...(detalhe.relatorio.nps
                  ? [
                      [
                        t("NPS"),
                        detalhe.relatorio.nps.nps,
                        t(
                          detalhe.relatorio.nps.respostas === 1
                            ? "Média {media} em 1 resposta"
                            : "Média {media} em {n} respostas",
                        )
                          .replace("{media}", String(detalhe.relatorio.nps.media).replace(".", ","))
                          .replace("{n}", String(detalhe.relatorio.nps.respostas)),
                      ] as const,
                    ]
                  : []),
              ].map(([rotulo, n, detalheDoNumero]) => (
                <div
                  key={String(rotulo)}
                  role="listitem"
                  className="rounded-lg bg-surface-elevated/60 p-3"
                >
                  <p className="text-[13px] text-muted-foreground">{rotulo}</p>
                  <p className="ds-numero-medio text-foreground tabular-nums">{n}</p>
                  {detalheDoNumero ? (
                    <p className="text-[13px] text-muted-foreground">{detalheDoNumero}</p>
                  ) : null}
                </div>
              ))}
            </div>

            {Object.keys(detalhe.relatorio.porResultado).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(detalhe.relatorio.porResultado).map(([r, n]) => (
                  <Badge key={r} variant="secondary">
                    {t(rotuloDoResultado(r))}: {n}
                  </Badge>
                ))}
              </div>
            )}

            {detalhe.contatos.length === 0 ? (
              <p className="py-6 text-center text-[15px] text-muted-foreground lg:text-sm">
                {t("Nenhum contato nesta campanha.")}
              </p>
            ) : (
              <Table className="min-w-[32rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Contato")}</TableHead>
                    <TableHead>{t("Situação")}</TableHead>
                    <TableHead>{t("Resultado")}</TableHead>
                    <TableHead numerico>{t("Tentativas")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detalhe.contatos.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">
                        {nomeDoContato(c.contacts) ??
                          c.crm_leads?.title ??
                          rotuloDoContato(c.contacts, t)}
                      </TableCell>
                      <TableCell>{t(ROTULO_DA_SITUACAO[c.situacao] ?? c.situacao)}</TableCell>
                      <TableCell>
                        {t(rotuloDoResultado(c.resultado as ResultadoDaLigacao | null))}
                      </TableCell>
                      <TableCell numerico>{c.tentativas}</TableCell>
                      <TableCell className="text-right">
                        {c.ultima_ligacao_id ? (
                          <Link
                            href={`/app/calls?ligacao=${c.ultima_ligacao_id}`}
                            className="font-medium text-accent underline-offset-4 hover:underline"
                          >
                            {t("Ver conversa")}
                          </Link>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
