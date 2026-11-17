"use client";

import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useT } from "@/hooks/i18n/useT";
import { rotuloDoIndicador } from "@/lib/plataformas-de-anuncio/meta/tabela-de-campanhas";
import type { LinhaDeCampanha } from "@/lib/plataformas-de-anuncio/types";

import { SemCampanhaNoPeriodo } from "../../_vazios";

/**
 * As 15 colunas.
 *
 * ─── A regra que atravessa o arquivo inteiro: ausência vira "—" ─────────────
 *
 * Nenhum `?? 0` aqui. Campanha que não veiculou volta da plataforma sem `cpm`,
 * sem `ctr` e sem `cpc`, e campanha sem vídeo volta sem as métricas de vídeo —
 * quatro das sete campanhas da conta sondada estavam no primeiro caso. Escrever
 * "0,00%" onde não houve medição é uma afirmação falsa com aparência de dado, e
 * quem lê não tem como distinguir de um zero real. "—" é a verdade e não custa
 * nada.
 */

/**
 * `effective_status` → português.
 *
 * O vocabulário é da plataforma e vale a pena traduzir por inteiro: os valores
 * compostos (`CAMPAIGN_PAUSED`, `ADSET_PAUSED`) são justamente os que explicam
 * por que uma campanha "ativa" não está entregando, que é a pergunta que traz
 * alguém a esta tela.
 */
const ESTADO_LEGIVEL: Record<string, string> = {
  ACTIVE: "Ativa",
  PAUSED: "Pausada",
  DELETED: "Excluída",
  ARCHIVED: "Arquivada",
  IN_PROCESS: "Em processamento",
  WITH_ISSUES: "Com problemas",
  CAMPAIGN_PAUSED: "Campanha pausada",
  ADSET_PAUSED: "Conjunto pausado",
  DISAPPROVED: "Reprovada",
  PENDING_REVIEW: "Em análise",
  PREAPPROVED: "Pré-aprovada",
  PENDING_BILLING_INFO: "Aguardando dados de cobrança",
};

/** Verde só para quem está realmente entregando; âmbar para o que pede atenção. */
const TOM_DO_ESTADO: Record<string, string> = {
  ACTIVE: "text-success",
  WITH_ISSUES: "text-warning",
  DISAPPROVED: "text-error",
  PENDING_BILLING_INFO: "text-warning",
  PENDING_REVIEW: "text-warning",
};

const TRACO = "—";

function Numero({ valor, casas = 0 }: { valor: number | null; casas?: number }) {
  if (valor === null) return <span className="text-muted-foreground">{TRACO}</span>;
  return (
    <>
      {valor.toLocaleString("pt-BR", {
        minimumFractionDigits: casas,
        maximumFractionDigits: casas,
      })}
    </>
  );
}

function Percentual({
  valor,
  casas = 2,
  titulo,
}: {
  valor: number | null;
  casas?: number;
  /**
   * Por que a célula está vazia, quando ela está vazia por FALTA e não por zero.
   *
   * Vem da ressalva da leitura (`avisos` da resposta): "—" sozinho não separa
   * "a plataforma não devolveu esta métrica" de "esta campanha não mediu", e é
   * essa diferença que muda a ação de quem opera.
   */
  titulo?: string;
}) {
  if (valor === null)
    return (
      <span className="text-muted-foreground" title={titulo}>
        {TRACO}
      </span>
    );
  return (
    <>
      {valor.toLocaleString("pt-BR", {
        minimumFractionDigits: casas,
        maximumFractionDigits: casas,
      })}
      %
    </>
  );
}

interface Props {
  linhas: LinhaDeCampanha[];
  /**
   * A moeda da CONTA, não a da instalação.
   *
   * Um token pode alcançar conta em USD e conta em BRL ao mesmo tempo. Formatar
   * tudo em real mostraria "R$ 364,63" para um gasto que foi em dólar — número
   * errado com aparência de certo, que é o pior erro possível numa tela de
   * custo. Vem de `/me/adaccounts`, por conta.
   */
  moeda: string;
  /**
   * Ressalvas da leitura, como a rota as devolve (`avisos`).
   *
   * Hoje só a coluna do Connect rate usa isto: quando a plataforma recusa os
   * campos da métrica, o número é AUSENTE (não zero) e a célula precisa dizer
   * isso no hover, em vez de mostrar um "—" mudo que parece medição faltando.
   */
  avisos?: string[];
}

export function TabelaDeCampanhas({ linhas, moeda, avisos }: Props) {
  const t = useT();

  /**
   * A ressalva da leitura, quando existe: é o `title` do "—" da coluna do
   * Connect rate. Sem ela, "não veio da plataforma" e "mediu zero" ficam
   * idênticos na tela — e o erro invisível é pior que o visível.
   */
  const ressalvaDoConnectRate = avisos?.length ? avisos.join(" ") : undefined;

  const dinheiro = (valor: number | null, casas = 2) => {
    if (valor === null) return <span className="text-muted-foreground">{TRACO}</span>;
    return (
      <>
        {valor.toLocaleString("pt-BR", {
          style: "currency",
          currency: moeda,
          minimumFractionDigits: casas,
          maximumFractionDigits: casas,
        })}
      </>
    );
  };

  const estado = (valor: string | null) => {
    if (!valor) return <span className="text-muted-foreground">{TRACO}</span>;
    return (
      <span className={TOM_DO_ESTADO[valor] ?? ""}>{t(ESTADO_LEGIVEL[valor] ?? valor)}</span>
    );
  };

  // Vazio tem duas causas opostas (a conta não tem campanha, ou nenhuma existia
  // no período) e a segunda se resolve mudando o período: o texto diz as duas.
  if (linhas.length === 0) return <SemCampanhaNoPeriodo plataforma="meta" />;

  return (
    /*
      O scroll horizontal mora na própria tabela da fundação, nunca no `<body>`.
      São 15 colunas; em telas estreitas a tabela rola dentro do cartão e a
      página segue parada, que é o combinado do produto para conteúdo largo.
    */
    <Card className="p-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 z-10 bg-surface">{t("Campanha")}</TableHead>
            <TableHead>{t("Status")}</TableHead>
            <TableHead>{t("Veiculação")}</TableHead>
            <TableHead numerico>{t("Resultado")}</TableHead>
            <TableHead numerico>{t("Custo por Resultado")}</TableHead>
            <TableHead numerico>{t("Valor Gasto")}</TableHead>
            <TableHead numerico>{t("Impressões")}</TableHead>
            <TableHead numerico>{t("Alcance")}</TableHead>
            <TableHead numerico>{t("CPM")}</TableHead>
            <TableHead numerico>{t("CTR")}</TableHead>
            {/*
              Coluna nova, logo depois do CTR — e a ÚNICA das duas derivadas que
              fica sem o numerador escrito no rótulo. Não é inconsistência: o
              Hook Rate precisa avisar que o numerador dele diverge do de
              mercado (3s → total de reproduções); aqui numerador e denominador
              são exatamente os do Gerenciador de Anúncios, então a fórmula só
              precisa estar a um hover de distância e o rótulo curto mantém a
              coluna da largura das vizinhas.

              Fica visível mesmo quando nenhuma linha tem valor (conta só com
              campanha de mensagem): coluna que aparece e some conforme o
              período faz a tabela pular, e "—" já diz o que precisa dizer.
            */}
            <TableHead
              numerico
              title={t("Visualizações da página ÷ cliques no link")}
            >
              {t("Connect rate")}
            </TableHead>
            <TableHead numerico>{t("Frequência")}</TableHead>
            <TableHead numerico>{t("CPC")}</TableHead>
            {/*
              O rótulo diz o numerador de propósito. O Hook Rate de mercado usa
              reproduções de 3 segundos, e esse campo FOI REMOVIDO da v22.0 —
              sobrou o total de reproduções, que dá um número maior. Uma coluna
              "Hook Rate" pelada não bateria com o Gerenciador e não explicaria
              por quê; com o numerador escrito, bate a conta na hora.
            */}
            <TableHead numerico title={t("Reproduções de vídeo ÷ impressões")}>
              {t("Hook Rate")}
              <span className="ml-1 font-normal text-muted-foreground">
                {t("(reproduções)")}
              </span>
            </TableHead>
            <TableHead numerico>{t("ThruPlays")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((linha) => {
            const rotulo = rotuloDoIndicador(linha.resultado.indicador);
            return (
              <TableRow key={linha.campanhaId}>
                <TableCell className="sticky left-0 z-10 max-w-[9rem] bg-surface font-medium md:max-w-[22rem]">
                  <span className="block max-w-[9rem] truncate md:max-w-[22rem]" title={linha.nome}>
                    {linha.nome}
                  </span>
                </TableCell>
                <TableCell>{estado(linha.status)}</TableCell>
                <TableCell>{estado(linha.veiculacao)}</TableCell>
                <TableCell numerico>
                  <Numero valor={linha.resultado.valor} />
                  {/*
                    O rótulo do indicador viaja com o número. "15" sozinho não
                    diz se são conversas, cadastros ou compras — e a tabela
                    mistura objetivos, então a mesma coluna significa coisas
                    diferentes em linhas vizinhas.
                  */}
                  {rotulo && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {t(rotulo)}
                    </span>
                  )}
                </TableCell>
                <TableCell numerico>
                  {dinheiro(linha.resultado.custoPorResultado)}
                </TableCell>
                <TableCell numerico>{dinheiro(linha.gasto)}</TableCell>
                <TableCell numerico>
                  <Numero valor={linha.impressoes} />
                </TableCell>
                <TableCell numerico>
                  <Numero valor={linha.alcance} />
                </TableCell>
                <TableCell numerico>{dinheiro(linha.cpm)}</TableCell>
                <TableCell numerico>
                  <Percentual valor={linha.ctr} />
                </TableCell>
                <TableCell numerico>
                  <Percentual valor={linha.connectRate} titulo={ressalvaDoConnectRate} />
                </TableCell>
                <TableCell numerico>
                  <Numero valor={linha.frequencia} casas={2} />
                </TableCell>
                <TableCell numerico>{dinheiro(linha.cpc)}</TableCell>
                <TableCell numerico>
                  <Percentual valor={linha.hookRate} />
                </TableCell>
                <TableCell numerico>
                  <Numero valor={linha.thruPlays} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
