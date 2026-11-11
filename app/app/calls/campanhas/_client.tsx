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
import { ROTULO_DO_MOTIVO, ROTULO_DO_RESULTADO, type MotivoDaLigacao, type ResultadoDaLigacao } from "@/lib/voice/ligacao-ia/missao";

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
  relatorio: { notaMedia: number | null; total: number; porSituacao: Record<string, number>; porResultado: Record<string, number> };
  contatos: Array<{
    id: string;
    situacao: string;
    tentativas: number;
    resultado: string | null;
    ultima_ligacao_id: string | null;
    contacts: { display_name: string | null } | null;
    crm_leads: { title: string | null } | null;
  }>;
}

const MOTIVOS_DA_CAMPANHA: MotivoDaLigacao[] = ["validar_numero", "qualificar", "retomar"];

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
        const publico = etiqueta.trim()
          ? { etiqueta: etiqueta.trim(), ...(funilId ? { pipeline_id: funilId } : {}) }
          : { pipeline_id: funilId, ...(etapaId ? { stage_id: etapaId } : {}) };
        const r = await apiClient.post<{ data: { id: string; contatos: number } }>("/api/v1/ligacao-ia/campanhas", {
          nome: nome.trim(),
          motivo,
          publico,
          simultaneas: Number(simultaneas),
          tentativas_max: Number(tentativas),
        });
        toast.success(t("Campanha criada com {n} contatos.").replace("{n}", String(r.data.contatos)));
        setNome("");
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

  const podeCriar = nome.trim().length > 0 && (Boolean(funilId) || etiqueta.trim().length > 0) && !criando;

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
                ].map(([rotulo, n]) => (
                  <div key={String(rotulo)} role="listitem" className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">{rotulo}</p>
                    <p className="text-xl font-semibold tabular-nums">{n}</p>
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
                        <td className="py-2 pr-3">{c.contacts?.display_name ?? c.crm_leads?.title ?? "—"}</td>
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
