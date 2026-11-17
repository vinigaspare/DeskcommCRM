"use client";

import { useState } from "react";

import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Card } from "@/components/ui/card";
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
import { ChartBar, CurrencyDollar, Megaphone, ShoppingCart } from "@/lib/ui/icons";

import {
  AtualizarNoCabecalho,
  EsqueletoDaTabela,
  haDias,
  PERSONALIZADO,
  PeriodoDosAnuncios,
  type Preset,
} from "../../_periodo";
import { SemCampanhaNoPeriodo } from "../../_vazios";

/**
 * O corpo da tela de Google Ads (Nautilus 6.9): período, Atualizar, tabela.
 *
 * Base E: período em controle segmentado, Atualizar no cabeçalho da casca,
 * quatro cartões de número com os totais que a rota já devolve e a tabela
 * dentro de um cartão.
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
export function GoogleAdsClient() {
  const t = useT();
  const tag = useTagDeIdioma();
  const [preset, setPreset] = useState<Preset>("7");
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
  // Os cartões de número pedem texto, não elemento: as mesmas regras, em texto.
  const numeroEmTexto = (v: number | null, casas = 0) =>
    v === null ? TRACO : v.toLocaleString(tag, { minimumFractionDigits: casas, maximumFractionDigits: casas });
  const dinheiroEmTexto = (v: number | null) =>
    v === null ? TRACO : v.toLocaleString(tag, { style: "currency", currency: moeda });

  function trocarPreset(valor: Preset) {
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

  // Primeira leitura: os cartões e a tabela mostram esqueleto na altura final.
  const primeiraLeitura = !dados && !erro && campanhas.isFetching;

  return (
    <div className="flex flex-col gap-4">
      <AtualizarNoCabecalho aoAtualizar={() => campanhas.refetch()} carregando={campanhas.isFetching} />

      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
        <PeriodoDosAnuncios
          preset={preset}
          aoTrocarPreset={trocarPreset}
          intervalo={intervalo}
          aoMudarIntervalo={setIntervalo}
        />
      </div>

      {erro && (
        <Card role="alert" className="bg-error-bg p-4 text-sm text-error-fg">
          <p className="font-medium">{mensagem}</p>
          {detalhe && <p className="mt-1 break-words">{detalhe}</p>}
          {podeReconectar && (
            <a className="mt-2 inline-flex min-h-11 items-center font-medium underline underline-offset-2 lg:min-h-0" href="/app/settings/conversoes">
              {t("Abrir Configurações › Conversões")}
            </a>
          )}
          {erro instanceof ApiError && (
            <p className="mt-1 text-xs break-all">
              {t("Código")}: {erro.code} · {t("Requisição")}: {erro.requestId}
            </p>
          )}
        </Card>
      )}

      {/* Os totais vêm prontos da rota (`totais`): a tela não soma nada. */}
      {(dados || primeiraLeitura) && !erro && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <CartaoDeNumero
            rotulo={t("Custo")}
            icone={CurrencyDollar}
            valor={dinheiroEmTexto(dados?.totais.custo ?? null)}
            carregando={primeiraLeitura}
          />
          <CartaoDeNumero
            rotulo={t("Cliques")}
            icone={Megaphone}
            valor={numeroEmTexto(dados?.totais.cliques ?? null)}
            carregando={primeiraLeitura}
          />
          <CartaoDeNumero
            rotulo={t("Conversões")}
            icone={ShoppingCart}
            valor={numeroEmTexto(dados?.totais.conversoes ?? null, 1)}
            carregando={primeiraLeitura}
          />
          <CartaoDeNumero
            rotulo={t("Custo por conversão")}
            icone={ChartBar}
            valor={dinheiroEmTexto(dados?.totais.custoPorConversao ?? null)}
            carregando={primeiraLeitura}
          />
        </div>
      )}

      {primeiraLeitura && <EsqueletoDaTabela />}

      {dados && !erro && (
        <>
          {dados.campanhas.length === 0 ? (
            <SemCampanhaNoPeriodo plataforma="google" />
          ) : (
            // A rolagem horizontal fica na tabela, dentro do cartão, nunca na página.
            <Card className="p-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 z-10 bg-surface">{t("Campanha")}</TableHead>
                    <TableHead>{t("Status")}</TableHead>
                    <TableHead>{t("Tipo")}</TableHead>
                    <TableHead numerico>{t("Custo")}</TableHead>
                    <TableHead numerico>{t("Impressões")}</TableHead>
                    <TableHead numerico>{t("Cliques")}</TableHead>
                    <TableHead numerico>{t("CTR")}</TableHead>
                    <TableHead numerico>{t("CPC médio")}</TableHead>
                    <TableHead numerico>{t("Conversões")}</TableHead>
                    <TableHead numerico>{t("Custo por conversão")}</TableHead>
                    <TableHead numerico>{t("Valor das conversões")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.campanhas.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="sticky left-0 z-10 max-w-64 truncate bg-surface font-medium" title={c.nome}>
                        {c.nome}
                      </TableCell>
                      <TableCell className={c.status === "ENABLED" ? "text-success" : ""}>
                        {t(ESTADO[c.status] ?? c.status) || TRACO}
                      </TableCell>
                      <TableCell>{t(TIPO[c.tipo] ?? c.tipo) || TRACO}</TableCell>
                      <TableCell numerico>{dinheiro(c.custo)}</TableCell>
                      <TableCell numerico>{numero(c.impressoes)}</TableCell>
                      <TableCell numerico>{numero(c.cliques)}</TableCell>
                      <TableCell numerico>{percentual(c.ctr)}</TableCell>
                      <TableCell numerico>{dinheiro(c.cpcMedio)}</TableCell>
                      <TableCell numerico>{numero(c.conversoes, 1)}</TableCell>
                      <TableCell numerico>{dinheiro(c.custoPorConversao)}</TableCell>
                      <TableCell numerico>{dinheiro(c.valorDasConversoes)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="sticky left-0 z-10 bg-surface font-medium">{t("Total")}</TableCell>
                    <TableCell />
                    <TableCell />
                    <TableCell numerico>{dinheiro(dados.totais.custo)}</TableCell>
                    <TableCell numerico>{numero(dados.totais.impressoes)}</TableCell>
                    <TableCell numerico>{numero(dados.totais.cliques)}</TableCell>
                    <TableCell numerico>{percentual(dados.totais.ctr)}</TableCell>
                    <TableCell numerico>{dinheiro(dados.totais.cpcMedio)}</TableCell>
                    <TableCell numerico>{numero(dados.totais.conversoes, 1)}</TableCell>
                    <TableCell numerico>{dinheiro(dados.totais.custoPorConversao)}</TableCell>
                    <TableCell numerico>{dinheiro(dados.totais.valorDasConversoes)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </Card>
          )}
          <p className="text-xs text-muted-foreground">
            {t("Conta")} {dados.conta} · {t("Período")}: {intervalo.de} {t("a")} {intervalo.ate} · {t("lido em")}{" "}
            {new Date(dados.lido_em).toLocaleString(tag)}
          </p>
        </>
      )}

    </div>
  );
}
