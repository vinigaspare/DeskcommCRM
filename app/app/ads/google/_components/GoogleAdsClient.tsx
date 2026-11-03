"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useGoogleCampaigns } from "@/hooks/ads/useGoogleAds";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { ApiError } from "@/lib/api/types";

/**
 * O corpo da tela de Google Ads (Nautilus 6.9): período, Atualizar, tabela.
 *
 * Cada código de falha tem a sua frase porque cada um pede uma ação diferente
 * de pessoas diferentes: o developer token é de quem mantém o servidor, a
 * reconexão é de quem administra a empresa, a permissão é da conta no Google.
 */
const MENSAGEM_POR_CODIGO: Record<string, string> = {
  ads_sem_conexao: "Nenhuma conta do Google Ads conectada.",
  ads_google_sem_developer_token:
    "Esta instalação ainda não pode ler o Google Ads: falta o developer token aprovado. Isso é configuração do servidor.",
  ads_google_reconectar:
    "A autorização do Google não inclui a leitura do Google Ads. Reconecte o Google em Configurações › Conversões.",
  ads_permissao_insuficiente:
    "O Google recusou o acesso a esta conta. Confira o Customer ID, a conta de gerente e se o login autorizado tem acesso a ela.",
  ads_google_recusado: "O Google recusou a consulta.",
  ads_cifra_indisponivel:
    "A chave de criptografia da instalação não está disponível, então a autorização guardada não pode ser lida. Isso é configuração do servidor.",
  upstream_unavailable: "Não consegui falar com o Google agora. Tente atualizar em instantes.",
  forbidden_role: "Seu papel não permite ver os dados de anúncios.",
};

/** O estado da campanha no vocabulário do Google, em português. */
const ESTADO: Record<string, string> = {
  ENABLED: "Ativa",
  PAUSED: "Pausada",
  REMOVED: "Removida",
};

/** `advertising_channel_type` → o nome que aparece no painel do Google. */
const TIPO: Record<string, string> = {
  SEARCH: "Pesquisa",
  PERFORMANCE_MAX: "Performance Max",
  DISPLAY: "Display",
  VIDEO: "Vídeo",
  SHOPPING: "Shopping",
  DEMAND_GEN: "Demand Gen",
  DISCOVERY: "Discovery",
  MULTI_CHANNEL: "App",
  LOCAL: "Local",
  SMART: "Inteligente",
  HOTEL: "Hotel",
  LOCAL_SERVICES: "Serviços locais",
};

const TRACO = "—";
const PERSONALIZADO = "personalizado";

const comoData = (d: Date) => d.toISOString().slice(0, 10);
const ontem = () => new Date(Date.now() - 24 * 60 * 60 * 1000);

function haDias(dias: number): { de: string; ate: string } {
  const fim = ontem();
  return { de: comoData(new Date(fim.getTime() - (dias - 1) * 24 * 60 * 60 * 1000)), ate: comoData(fim) };
}

export function GoogleAdsClient() {
  const t = useT();
  const tag = useTagDeIdioma();
  const [preset, setPreset] = useState("7");
  const [intervalo, setIntervalo] = useState(() => haDias(7));

  const campanhas = useGoogleCampaigns(intervalo);
  const dados = campanhas.data?.data;
  const moeda = dados?.moeda ?? "BRL";

  const numero = (v: number | null, casas = 0) =>
    v === null ? (
      <span className="text-muted-foreground">{TRACO}</span>
    ) : (
      v.toLocaleString(tag, { minimumFractionDigits: casas, maximumFractionDigits: casas })
    );
  const dinheiro = (v: number | null) =>
    v === null ? (
      <span className="text-muted-foreground">{TRACO}</span>
    ) : (
      v.toLocaleString(tag, { style: "currency", currency: moeda })
    );
  const percentual = (v: number | null) =>
    v === null ? <span className="text-muted-foreground">{TRACO}</span> : `${numero(v, 2)}%`;

  function trocarPreset(valor: string) {
    setPreset(valor);
    if (valor !== PERSONALIZADO) setIntervalo(haDias(Number(valor)));
  }

  const erro = campanhas.error;
  const mensagem =
    erro instanceof ApiError
      ? t(MENSAGEM_POR_CODIGO[erro.code] ?? "Não consegui carregar os dados agora.")
      : t("Não consegui carregar os dados agora.");
  // O detalhe do Google só ajuda quando a frase é genérica ("recusou a consulta").
  const detalhe = erro instanceof ApiError && erro.code === "ads_google_recusado" ? erro.message : null;
  const podeReconectar = erro instanceof ApiError && erro.code === "ads_google_reconectar";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="periodo">{t("Período")}</Label>
          <Select value={preset} onValueChange={trocarPreset}>
            <SelectTrigger id="periodo" className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">{t("Últimos 7 dias")}</SelectItem>
              <SelectItem value="14">{t("Últimos 14 dias")}</SelectItem>
              <SelectItem value="30">{t("Últimos 30 dias")}</SelectItem>
              <SelectItem value="90">{t("Últimos 90 dias")}</SelectItem>
              <SelectItem value={PERSONALIZADO}>{t("Personalizado")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {preset === PERSONALIZADO && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="de">{t("De")}</Label>
              <Input
                id="de"
                type="date"
                className="w-40"
                value={intervalo.de}
                max={intervalo.ate}
                onChange={(e) => setIntervalo((i) => ({ ...i, de: e.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ate">{t("Até")}</Label>
              <Input
                id="ate"
                type="date"
                className="w-40"
                value={intervalo.ate}
                min={intervalo.de}
                max={comoData(ontem())}
                onChange={(e) => setIntervalo((i) => ({ ...i, ate: e.target.value }))}
              />
            </div>
          </>
        )}

        <Button onClick={() => campanhas.refetch()} disabled={campanhas.isFetching}>
          {campanhas.isFetching ? t("Atualizando…") : t("Atualizar")}
        </Button>
      </div>

      {erro && (
        <div role="alert" className="rounded-md border border-error/40 bg-error/10 p-4 text-sm">
          <p className="font-medium">{mensagem}</p>
          {detalhe && <p className="mt-1">{detalhe}</p>}
          {podeReconectar && (
            <a className="mt-2 inline-block font-medium underline underline-offset-2" href="/app/settings/conversoes">
              {t("Abrir Configurações › Conversões")}
            </a>
          )}
          {erro instanceof ApiError && (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Código")}: {erro.code} · {t("Requisição")}: {erro.requestId}
            </p>
          )}
        </div>
      )}

      {dados && !erro && (
        <>
          {dados.campanhas.length === 0 ? (
            <p className="rounded-md border p-4 text-sm text-muted-foreground">
              {t(
                "Nenhuma campanha neste período. Ou a conta ainda não tem campanhas, ou elas não veicularam nas datas escolhidas.",
              )}
            </p>
          ) : (
            // A rolagem horizontal fica no quadro da tabela, nunca na página.
            <div tabIndex={0} className="overflow-x-auto rounded-md border focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 z-10 bg-bg">{t("Campanha")}</TableHead>
                    <TableHead>{t("Status")}</TableHead>
                    <TableHead>{t("Tipo")}</TableHead>
                    <TableHead className="text-right">{t("Custo")}</TableHead>
                    <TableHead className="text-right">{t("Impressões")}</TableHead>
                    <TableHead className="text-right">{t("Cliques")}</TableHead>
                    <TableHead className="text-right">{t("CTR")}</TableHead>
                    <TableHead className="text-right">{t("CPC médio")}</TableHead>
                    <TableHead className="text-right">{t("Conversões")}</TableHead>
                    <TableHead className="text-right">{t("Custo por conversão")}</TableHead>
                    <TableHead className="text-right">{t("Valor das conversões")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.campanhas.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="sticky left-0 z-10 max-w-64 truncate bg-bg font-medium" title={c.nome}>
                        {c.nome}
                      </TableCell>
                      <TableCell className={c.status === "ENABLED" ? "text-success" : ""}>
                        {t(ESTADO[c.status] ?? c.status) || TRACO}
                      </TableCell>
                      <TableCell>{t(TIPO[c.tipo] ?? c.tipo) || TRACO}</TableCell>
                      <TableCell className="text-right">{dinheiro(c.custo)}</TableCell>
                      <TableCell className="text-right">{numero(c.impressoes)}</TableCell>
                      <TableCell className="text-right">{numero(c.cliques)}</TableCell>
                      <TableCell className="text-right">{percentual(c.ctr)}</TableCell>
                      <TableCell className="text-right">{dinheiro(c.cpcMedio)}</TableCell>
                      <TableCell className="text-right">{numero(c.conversoes, 1)}</TableCell>
                      <TableCell className="text-right">{dinheiro(c.custoPorConversao)}</TableCell>
                      <TableCell className="text-right">{dinheiro(c.valorDasConversoes)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="sticky left-0 z-10 bg-bg font-medium">{t("Total")}</TableCell>
                    <TableCell />
                    <TableCell />
                    <TableCell className="text-right">{dinheiro(dados.totais.custo)}</TableCell>
                    <TableCell className="text-right">{numero(dados.totais.impressoes)}</TableCell>
                    <TableCell className="text-right">{numero(dados.totais.cliques)}</TableCell>
                    <TableCell className="text-right">{percentual(dados.totais.ctr)}</TableCell>
                    <TableCell className="text-right">{dinheiro(dados.totais.cpcMedio)}</TableCell>
                    <TableCell className="text-right">{numero(dados.totais.conversoes, 1)}</TableCell>
                    <TableCell className="text-right">{dinheiro(dados.totais.custoPorConversao)}</TableCell>
                    <TableCell className="text-right">{dinheiro(dados.totais.valorDasConversoes)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t("Conta")} {dados.conta} · {t("Período")}: {intervalo.de} {t("a")} {intervalo.ate} · {t("lido em")}{" "}
            {new Date(dados.lido_em).toLocaleString(tag)}
          </p>
        </>
      )}

      {campanhas.isLoading && !erro && (
        <p className="text-sm text-muted-foreground">{t("Carregando campanhas…")}</p>
      )}
    </div>
  );
}
