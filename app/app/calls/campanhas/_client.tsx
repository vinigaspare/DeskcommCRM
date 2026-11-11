"use client";
/**
 * NAUTILUS (6.6, parte 2): a tela das campanhas de ligação da IA.
 *
 * À esquerda, criar uma campanha e a lista das que existem. À direita, a
 * campanha escolhida: iniciar ou pausar, o relatório da rodada e cada contato
 * com o resultado e o link para a conversa na íntegra em Chamadas.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { nomeDoContato, rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { lerListaColada } from "@/lib/voice/campanhas/lista-colada";
import { ROTULO_DO_MOTIVO, ROTULO_DO_RESULTADO, type MotivoDaLigacao, type ResultadoDaLigacao } from "@/lib/voice/ligacao-ia/missao";

/** Ids dos campos de repetição, fora do JSX para não serem lidos como texto de tela. */
const ID_DA_REPETICAO = { naoAtendeu: "campanha-rep-nao-atendeu", falhou: "campanha-rep-falhou", remarcar: "campanha-rep-remarcar" } as const;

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
    total: number; porSituacao: Record<string, number>; porResultado: Record<string, number> };
  contatos: Array<{
    id: string;
    situacao: string;
    tentativas: number;
    resultado: string | null;
    ultima_ligacao_id: string | null;
    contacts: { name: string | null; display_name: string | null; phone_number: string | null } | null;
    crm_leads: { title: string | null } | null;
  }>;
}

const MOTIVOS_DA_CAMPANHA: MotivoDaLigacao[] = ["validar_numero", "qualificar", "retomar", "cobrar", "pesquisa_nps"];

/** Modelos prontos (como os cenários da 3C): preenchem o formulário, que continua editável. */
const MODELOS: Array<{ id: string; rotulo: string; motivo: MotivoDaLigacao; instrucoes: string; naoAtendeu: string; tentativas: string }> = [
  { id: "validar", rotulo: "Validar uma lista de prospecção", motivo: "validar_numero", instrucoes: "", naoAtendeu: "240", tentativas: "3" },
  { id: "qualificar", rotulo: "Qualificar quem chegou pelo site", motivo: "qualificar", instrucoes: "", naoAtendeu: "120", tentativas: "3" },
  {
    id: "reativar",
    rotulo: "Reativar quem sumiu",
    motivo: "retomar",
    instrucoes: "Se a pessoa ainda tiver interesse, ofereça uma avaliação sem custo e diga que alguém da equipe confirma o horário.",
    naoAtendeu: "1440",
    tentativas: "2",
  },
  {
    id: "cobrar",
    rotulo: "Lembrar parcelas em atraso",
    motivo: "cobrar",
    instrucoes: "Pode oferecer pagar em até 3 vezes sem juros, com a primeira parcela em até 7 dias. Não ofereça desconto.",
    naoAtendeu: "240",
    tentativas: "3",
  },
  { id: "nps", rotulo: "Pesquisa de satisfação", motivo: "pesquisa_nps", instrucoes: "", naoAtendeu: "1440", tentativas: "2" },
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

function rotuloDoResultado(r: string | null): string {
  if (!r) return "—";
  return (ROTULO_DO_RESULTADO as Record<string, string>)[r] ?? r;
}

export function CampanhasDeLigacao({ funis }: { funis: FunilParaEscolher[] }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [escolhida, setEscolhida] = useState<string | null>(null);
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

  const { data: campanhas = [] } = useQuery({
    queryKey: ["campanhas-de-ligacao"],
    queryFn: async () => (await apiClient.get<{ data: Campanha[] }>("/api/v1/ligacao-ia/campanhas")).data,
    refetchInterval: 15_000,
  });
  const { data: detalhe } = useQuery({
    queryKey: ["campanha-de-ligacao", escolhida],
    enabled: Boolean(escolhida),
    queryFn: async () => (await apiClient.get<{ data: Detalhe }>(`/api/v1/ligacao-ia/campanhas/${escolhida}`)).data,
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
        const r = await apiClient.post<{ data: { id: string; contatos: number } }>("/api/v1/ligacao-ia/campanhas", {
          nome: nome.trim(),
          motivo,
          publico,
          simultaneas: Number(simultaneas),
          tentativas_max: Number(tentativas),
          repeticao,
          janela,
          ...(instrucoes.trim() ? { instrucoes: instrucoes.trim() } : {}),
          ...(linhas.length > 0 ? { lista: linhas } : {}),
        });
        toast.success(t("Campanha criada com {n} contatos.").replace("{n}", String(r.data.contatos)));
        setNome("");
        setLista("");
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
    nome.trim().length > 0 && (Boolean(funilId) || etiqueta.trim().length > 0) && Boolean(inicio) === Boolean(fim) && !criando;

  return (
    <div className="flex h-full min-w-0 flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{t("Campanhas de ligação")}</h1>
          <Link href="/app/calls" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            {t("Ver as chamadas")}
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          {t(
            "A IA liga para os negócios escolhidos, algumas ligações ao mesmo tempo, no horário de ligação da empresa. Quem não atende recebe outra tentativa depois do intervalo.",
          )}
        </p>
      </header>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="flex flex-col gap-3 p-4">
            <h2 className="text-base font-medium">{t("Nova campanha")}</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-modelo">{t("Começar de um modelo (opcional)")}</Label>
              <select
                id="campanha-modelo"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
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
              <Input id="campanha-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("Ex.: validar a lista de clínicas de Caxias")} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-motivo">{t("Motivo")}</Label>
              <select
                id="campanha-motivo"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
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
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-instrucoes">{t("Recado da equipe para a IA (opcional)")}</Label>
              <textarea
                id="campanha-instrucoes"
                className="min-h-16 rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={instrucoes}
                onChange={(e) => setInstrucoes(e.target.value)}
                placeholder={t("O que a IA pode oferecer e o que não pode dizer.")}
              />
              {motivo === "cobrar" && (
                <p className="text-xs text-muted-foreground">
                  {t("Cobrança segue o Código de Defesa do Consumidor: a IA só fala com o titular, não ameaça e só oferece o que estiver aqui. Confira as regras com o seu jurídico antes de usar.")}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-funil">{t("Funil")}</Label>
              <select
                id="campanha-funil"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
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
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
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
              <Input id="campanha-etiqueta" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="campanha-lista">{t("Ou cole a lista da planilha (nome; telefone por linha)")}</Label>
              <textarea
                id="campanha-lista"
                className="min-h-20 rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={lista}
                onChange={(e) => setLista(e.target.value)}
                placeholder={"Renan; (54) 99999-0000"}
              />
              {lista.trim() && (
                <p className="text-xs text-muted-foreground">
                  {t("{n} contatos na lista. Entram como negócios no funil escolhido.").replace("{n}", String(lerListaColada(lista).length))}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-inicio">{t("Liga a partir de (opcional)")}</Label>
                <Input id="campanha-inicio" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-fim">{t("Até")}</Label>
                <Input id="campanha-fim" type="time" value={fim} onChange={(e) => setFim(e.target.value)} />
              </div>
            </div>
            <fieldset className="flex flex-col gap-2 rounded-md border p-3">
              <legend className="px-1 text-xs text-muted-foreground">{t("Tentar de novo em quantos minutos (0 = não tentar)")}</legend>
              {[
                { id: ID_DA_REPETICAO.naoAtendeu, rotulo: t("Não atendeu ou caixa postal"), valor: repNaoAtendeu, mudar: setRepNaoAtendeu },
                { id: ID_DA_REPETICAO.falhou, rotulo: t("Falhou ao ligar"), valor: repFalhou, mudar: setRepFalhou },
                { id: ID_DA_REPETICAO.remarcar, rotulo: t("Pediu para ligar depois"), valor: repRemarcar, mudar: setRepRemarcar },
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
                <Input id="campanha-simultaneas" type="number" min={1} max={10} value={simultaneas} onChange={(e) => setSimultaneas(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="campanha-tentativas">{t("Tentativas")}</Label>
                <Input id="campanha-tentativas" type="number" min={1} max={5} value={tentativas} onChange={(e) => setTentativas(e.target.value)} />
              </div>
            </div>
            <Button onClick={criar} disabled={!podeCriar}>
              {criando ? t("Criando…") : t("Criar campanha")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("Entram os negócios abertos de agora. A campanha nasce parada: confira e clique em Iniciar.")}
            </p>
          </Card>

          <Card className="flex flex-col gap-1 p-2">
            {campanhas.length === 0 ? (
              <p className="p-2 text-sm text-muted-foreground">{t("Nenhuma campanha ainda.")}</p>
            ) : (
              campanhas.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setEscolhida(c.id)}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-muted ${escolhida === c.id ? "bg-muted" : ""}`}
                >
                  <span className="min-w-0 truncate">{c.nome}</span>
                  <Badge variant="outline">{t(ROTULO_DA_SITUACAO[c.situacao] ?? c.situacao)}</Badge>
                </button>
              ))
            )}
          </Card>
        </div>

        <Card className="flex min-w-0 flex-col gap-4 p-4">
          {!detalhe ? (
            <p className="text-sm text-muted-foreground">{t("Escolha uma campanha para ver o andamento.")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-medium">{detalhe.campanha.nome}</h2>
                  <p className="text-sm text-muted-foreground">
                    {t(ROTULO_DO_MOTIVO[detalhe.campanha.motivo])} · {t("{n} ao mesmo tempo").replace("{n}", String(detalhe.campanha.simultaneas))} ·{" "}
                    {t("até {n} tentativas").replace("{n}", String(detalhe.campanha.tentativas_max))}
                  </p>
                </div>
                {detalhe.campanha.situacao === "rodando" ? (
                  <Button variant="outline" onClick={() => mudar("pausar")} disabled={mudando}>
                    {t("Pausar")}
                  </Button>
                ) : detalhe.campanha.situacao !== "concluida" ? (
                  <Button onClick={() => mudar("iniciar")} disabled={mudando || detalhe.relatorio.total === 0}>
                    {t("Iniciar")}
                  </Button>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="list" aria-label={t("Relatório da rodada")}>
                {[
                  [t("Contatos"), detalhe.relatorio.total],
                  [t("Na fila"), detalhe.relatorio.porSituacao.pendente ?? 0],
                  [t("Em ligação"), detalhe.relatorio.porSituacao.em_ligacao ?? 0],
                  [t("Encerrados"), (detalhe.relatorio.porSituacao.concluido ?? 0) + (detalhe.relatorio.porSituacao.esgotado ?? 0) + (detalhe.relatorio.porSituacao.recusado ?? 0)],
                  ...(detalhe.relatorio.notaMedia != null ? [[t("Nota média"), detalhe.relatorio.notaMedia] as const] : []),
                  ...(detalhe.relatorio.nps
                    ? [
                        [
                          t("NPS"),
                          detalhe.relatorio.nps.nps,
                          t(detalhe.relatorio.nps.respostas === 1 ? "Média {media} em 1 resposta" : "Média {media} em {n} respostas")
                            .replace("{media}", String(detalhe.relatorio.nps.media).replace(".", ","))
                            .replace("{n}", String(detalhe.relatorio.nps.respostas)),
                        ] as const,
                      ]
                    : []),
                ].map(([rotulo, n, detalheDoNumero]) => (
                  <div key={String(rotulo)} role="listitem" className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">{rotulo}</p>
                    <p className="text-xl font-semibold tabular-nums">{n}</p>
                    {detalheDoNumero ? <p className="text-xs text-muted-foreground">{detalheDoNumero}</p> : null}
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

              <div className="min-w-0 overflow-x-auto">
                <table className="w-full min-w-[32rem] text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3 font-normal">{t("Contato")}</th>
                      <th className="py-2 pr-3 font-normal">{t("Situação")}</th>
                      <th className="py-2 pr-3 font-normal">{t("Resultado")}</th>
                      <th className="py-2 pr-3 font-normal">{t("Tentativas")}</th>
                      <th className="py-2 font-normal" />
                    </tr>
                  </thead>
                  <tbody>
                    {detalhe.contatos.map((c) => (
                      <tr key={c.id} className="border-t">
                        <td className="py-2 pr-3">{nomeDoContato(c.contacts) ?? c.crm_leads?.title ?? rotuloDoContato(c.contacts, t)}</td>
                        <td className="py-2 pr-3">{t(ROTULO_DA_SITUACAO[c.situacao] ?? c.situacao)}</td>
                        <td className="py-2 pr-3">{t(rotuloDoResultado(c.resultado as ResultadoDaLigacao | null))}</td>
                        <td className="py-2 pr-3 tabular-nums">{c.tentativas}</td>
                        <td className="py-2 text-right">
                          {c.ultima_ligacao_id ? (
                            <Link href={`/app/calls?ligacao=${c.ultima_ligacao_id}`} className="text-primary underline-offset-4 hover:underline">
                              {t("Ver conversa")}
                            </Link>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
