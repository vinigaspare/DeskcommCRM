"use client";
/**
 * NAUTILUS (Fase 2 do plano de paridade com a 3C): "Eu ligo", na ficha do negócio,
 * ao lado do "IA liga". ("Ligar" sozinho já é chave do dicionário no sentido de
 * ativar, e em espanhol sairia "Activar".)
 *
 * Um clique e a ligação sai pela linha da própria pessoa na API4COM: o Webphone
 * dela (a extensão do Chrome) atende sozinho, e a API4COM liga para o contato.
 * Some quando ninguém na empresa conectou linha: um botão que só manda conectar
 * ensinaria a não clicar, e a porta para conectar é o Perfil. Com linha na
 * empresa e sem linha da pessoa, o clique explica como conectar.
 *
 * Depois que a ligação termina, quem ligou marca como foi (resultado e anotação),
 * e isso fica na ligação, que aparece aqui e em Chamadas.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { Phone } from "@/lib/ui/icons";
import {
  RESULTADOS_DA_PESSOA,
  ROTULO_DO_RESULTADO_DA_PESSOA,
  type ResultadoDaPessoa,
} from "@/lib/voice/api4com/vocabulario";

interface UltimaLigacao {
  id: string;
  minha: boolean;
  atendeu: boolean;
  duracao_s: number | null;
  recusa: string | null;
  sem_retorno: boolean;
  resultado: ResultadoDaPessoa | null;
  anotacao: string | null;
  pode_registrar: boolean;
}

interface EstadoDoLigar {
  linha: { ramal: string; situacao: "ativa" | "token_invalido" } | null;
  empresa_usa_linhas: boolean;
  pode: boolean;
  mensagem: string | null;
  em_andamento: { id: string; status: string } | null;
  ultimas: UltimaLigacao[];
}

function duracao(s: number | null): string {
  if (!s) return "";
  const m = Math.floor(s / 60);
  return m ? `${m}:${String(s % 60).padStart(2, "0")}` : `${s} s`;
}

export function LigarEuMesmo({ leadId }: { leadId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const chave = ["ligar", leadId];
  const [explicar, setExplicar] = useState(false);
  const [marcando, setMarcando] = useState<UltimaLigacao | null>(null);
  const [resultado, setResultado] = useState<ResultadoDaPessoa>("conversou");
  const [anotacao, setAnotacao] = useState("");

  const estado = useQuery({
    queryKey: chave,
    queryFn: async () => (await apiClient.get<{ data: EstadoDoLigar }>(`/api/v1/leads/${leadId}/ligar`)).data,
    // Enquanto há ligação aberta, a ficha acompanha: o fim chega pelo aviso ou pela rodada de 1 minuto.
    refetchInterval: (q) => (q.state.data?.em_andamento ? 5000 : false),
  });
  const aberta = Boolean(estado.data?.em_andamento);
  const estavaAberta = useRef(false);
  useEffect(() => {
    // A ligação fechou: a linha do tempo do negócio ganhou a atividade dela.
    if (estavaAberta.current && !aberta) void qc.invalidateQueries({ queryKey: ["timeline", leadId] });
    estavaAberta.current = aberta;
  }, [aberta, leadId, qc]);

  const ligar = useMutation({
    mutationFn: () => apiClient.post(`/api/v1/leads/${leadId}/ligar`, {}),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: chave });
      void qc.invalidateQueries({ queryKey: ["calls"] });
    },
  });

  const registrar = useMutation({
    mutationFn: (l: UltimaLigacao) =>
      apiClient.patch(`/api/v1/calls/${l.id}/resultado`, { resultado, ...(anotacao.trim() ? { anotacao: anotacao.trim() } : {}) }),
    onSuccess: () => {
      setMarcando(null);
      setAnotacao("");
      void qc.invalidateQueries({ queryKey: chave });
      void qc.invalidateQueries({ queryKey: ["calls"] });
      void qc.invalidateQueries({ queryKey: ["timeline", leadId] });
    },
  });

  const e = estado.data;
  if (!e || (!e.linha && !e.empresa_usa_linhas)) return null;

  const semLinha = !e.linha || e.linha.situacao === "token_invalido";
  const ultima = e.ultimas[0] ?? null;
  const paraMarcar = ultima && ultima.minha && ultima.pode_registrar && !ultima.resultado && !ultima.recusa && !ultima.sem_retorno ? ultima : null;

  let situacao: string | null = null;
  let alerta = false;
  if (ligar.isError) {
    situacao = ligar.error instanceof Error ? ligar.error.message : t("Não deu para ligar agora.");
    alerta = true;
  } else if (e.em_andamento) {
    situacao = e.em_andamento.status === "connected" ? t("Em ligação. Fale pelo Webphone.") : t("Chamando o contato. Fale pelo Webphone.");
  } else if (!semLinha && !e.pode && e.mensagem) {
    situacao = e.mensagem;
  } else if (ultima?.resultado) {
    situacao = `${t("Última ligação")}: ${t(ROTULO_DO_RESULTADO_DA_PESSOA[ultima.resultado])}${ultima.duracao_s ? ` · ${duracao(ultima.duracao_s)}` : ""}`;
  } else if (ultima && !ultima.atendeu && !ultima.recusa) {
    situacao = `${t("Última ligação")}: ${t("ninguém atendeu")}`;
  }

  return (
    <div className="flex min-w-0 flex-col items-end gap-0.5" data-testid="ligar-eu-mesmo">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!semLinha && (!e.pode || e.em_andamento !== null || ligar.isPending)}
        onClick={() => {
          if (semLinha) {
            setExplicar(true);
            return;
          }
          ligar.reset();
          ligar.mutate();
        }}
      >
        <Phone aria-hidden className="size-3.5" />
        {ligar.isPending ? t("Ligando para o contato…") : t("Eu ligo")}
      </Button>
      {situacao && (
        <span role={alerta ? "alert" : undefined} className={`max-w-[18rem] text-right text-[11px] ${alerta ? "text-destructive" : "text-text-muted"}`}>
          {situacao}
        </span>
      )}
      {paraMarcar && !e.em_andamento && (
        <button
          type="button"
          className="text-[11px] text-text-muted underline underline-offset-2 hover:text-text"
          onClick={() => {
            setResultado(paraMarcar.atendeu ? "conversou" : "nao_atendeu");
            setMarcando(paraMarcar);
          }}
        >
          {t("Marcar como foi a ligação")}
        </button>
      )}

      <Dialog open={explicar} onOpenChange={setExplicar}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Conecte o seu telefone")}</DialogTitle>
            <DialogDescription>
              {e.linha?.situacao === "token_invalido"
                ? t("A API4COM recusou o seu token. Cole um token novo no seu perfil para voltar a ligar.")
                : t("Para ligar daqui, conecte a sua linha da API4COM no seu perfil. Você atende no Webphone da API4COM, a extensão do Chrome, e cada ligação fica registrada na ficha.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setExplicar(false)}>
              {t("Agora não")}
            </Button>
            <Button asChild>
              <Link href="/app/settings/profile#telefone">{t("Ir para o perfil")}</Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={marcando !== null} onOpenChange={(aberto) => !aberto && setMarcando(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Como foi a ligação?")}</DialogTitle>
            <DialogDescription>{t("Fica registrado na ligação, aqui na ficha e em Chamadas.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <RadioGroup value={resultado} onValueChange={(v) => setResultado(v as ResultadoDaPessoa)} aria-label={t("Resultado da ligação")}>
              {RESULTADOS_DA_PESSOA.map((r) => (
                <RadioGroupItem key={r} value={r} label={t(ROTULO_DO_RESULTADO_DA_PESSOA[r])} />
              ))}
            </RadioGroup>
            <div className="grid gap-1.5">
              <Label htmlFor="ligacao-anotacao">{t("Anotação (opcional)")}</Label>
              <Textarea
                id="ligacao-anotacao"
                rows={3}
                maxLength={1000}
                value={anotacao}
                onChange={(ev) => setAnotacao(ev.target.value)}
                placeholder={t("Ex.: pediu proposta por e-mail até sexta")}
              />
            </div>
            {registrar.isError && (
              <p role="alert" className="text-sm text-destructive">
                {registrar.error instanceof Error ? registrar.error.message : t("Não deu para salvar agora.")}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setMarcando(null)}>
              {t("Cancelar")}
            </Button>
            <Button type="button" onClick={() => marcando && registrar.mutate(marcando)} disabled={registrar.isPending}>
              {registrar.isPending ? t("Salvando…") : t("Salvar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
