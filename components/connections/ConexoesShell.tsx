"use client";
import { useCallback, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { RedesSociaisClient } from "./RedesSociaisClient";
import { CanalGraphParceiroClient } from "./CanalGraphParceiroClient";
import { CanalOficialClient } from "./CanalOficialClient";
import { CanalParceiroClient } from "./CanalParceiroClient";
import { CanalVozClient } from "./CanalVozClient";
import { CabecalhoDoNumero, ConnectionsClient } from "./ConnectionsClient";
import { TemplatesClient } from "./TemplatesClient";
import { TemplatesParceiroClient } from "./TemplatesParceiroClient";
import { TelefoniaClient } from "./TelefoniaClient";
import { AcoesGerais } from "./AcoesGerais";
import { ListaDeCanais } from "./ListaDeCanais";
import { MenuDeConectar, MolduraDeConexoes, opcoesDeConectar } from "./MolduraDeConexoes";
import { CabecalhoDoDetalhe } from "./PecasDoDetalhe";
import {
  enderecoDeConexoes,
  lerLugar,
  linhaAberta,
  numeroEscolhido,
  type AbaDeConexoes,
  type EstadoDaLinha,
  type SubDeConexoes,
} from "./canais-da-lista";
import { useChannelSessions } from "@/hooks/channels/useChannelSessions";
import { useT } from "@/hooks/i18n/useT";
import { rotaDeTemplates } from "@/lib/channels/templates-fonte";

/**
 * Conexões — TODOS os canais em um lugar só.
 *
 * ─── Por que isto existe ────────────────────────────────────────────────────
 * Conectar o número por QR ficava aqui; conectar o número OFICIAL ficava em
 * Configurações; os templates, que só existem por causa do canal oficial, ficavam
 * numa terceira tela. Três lugares para uma coisa só — e o usuário precisava saber
 * de antemão que a resposta para "conectar meu WhatsApp" dependia de QUAL WhatsApp.
 *
 * A pergunta que a tela responde é "por onde meu negócio fala com o cliente". A
 * resposta é uma lista de canais, não um mapa do nosso código: quem instala não
 * sabe (nem deve saber) que um passa por QR e o outro por credencial da Meta.
 *
 * ─── Mestre e detalhe (base E, Etapa 3) ─────────────────────────────────────
 * A fileira de abas por tipo de transporte virou a coluna da esquerda: os
 * canais agrupados por tipo, cada um com o seu estado. O cartão da direita
 * desenha o detalhe do que está aberto, com o MESMO componente de antes para
 * cada tipo. Mudou o arranjo, não o que cada tela faz.
 *
 * Os modelos entram como aba do canal oficial, e não como item de topo, porque
 * eles NÃO existem fora dele: num canal por QR não há modelo a aprovar.
 * Promovê-los a item de primeiro nível sugeriria uma escolha que não existe.
 *
 * ─── O que está aberto vive na URL ──────────────────────────────────────────
 * `?aba=`, `?sub=` e `?canal=` em vez de estado só em memória: as rotas antigas
 * (`/app/settings/canal-oficial`, `/app/settings/templates`) redirecionam para cá
 * apontando a aba certa, e um link colado no chat abre onde deveria. `?aba=` e
 * `?sub=` são os de sempre; `?canal=` é novo e opcional: o número escolhido na
 * lista. Sem ele vale o primeiro da aba.
 */
export function ConexoesShell({
  wahaConfigured,
  wacallsConfigured,
  graphParceiro = null,
  loja = null,
}: {
  wahaConfigured: boolean;
  wacallsConfigured: boolean;
  /**
   * O canal parceiro que espelha a Cloud API (recorte do #1130) é OPCIONAL DA
   * INSTALAÇÃO e nasce desligado (decisão do dono, doc 54). `null` = a
   * instalação não o liga, e a linha nem é montada — nem por `?aba=` na URL.
   * O rótulo vem do servidor porque a tela não pode nomear provider.
   */
  graphParceiro?: { label: string } | null;
  /**
   * A loja, no grupo E-commerce. `null` = a integração não está configurada
   * nesta instalação, e a linha não aparece.
   */
  loja?: { estado: EstadoDaLinha } | null;
}) {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const lugar = lerLugar(params, !!graphParceiro);
  const { aba, sub } = lugar;
  const { data: sessoes } = useChannelSessions({ refetchInterval: 10_000 });
  const numero = numeroEscolhido(lugar, sessoes);

  const irPara = (proximaAba: AbaDeConexoes, proximaSub?: SubDeConexoes): void => {
    // `scroll: false`: trocar de aba não é navegar para outra página; jogar o
    // usuário para o topo a cada clique faz a tela parecer que recarregou.
    router.replace(
      enderecoDeConexoes({ aba: proximaAba, sub: proximaSub, canal: lugar.canal, detalhe: true }),
      { scroll: false },
    );
  };

  // O botão "Conectar canal" pede um número novo por QR a quem tem o diálogo do
  // código: a tela dos números. O pedido é um contador, e ela o atende uma vez.
  const [pedidoDeQr, setPedidoDeQr] = useState(0);
  const pedirQr = (): void => {
    setPedidoDeQr((n) => n + 1);
    if (aba !== "numeros" || !lugar.pedeDetalhe) {
      router.push(enderecoDeConexoes({ aba: "numeros", detalhe: true }), { scroll: false });
    }
  };
  const pedidoAtendido = useCallback(() => setPedidoDeQr(0), []);
  const aoCriarNumero = useCallback(
    (id: string) =>
      router.replace(enderecoDeConexoes({ aba: "numeros", canal: id }), { scroll: false }),
    [router],
  );

  const opcoes = opcoesDeConectar({
    t,
    graphParceiro,
    comLoja: !!loja,
    aoPedirQr: pedirQr,
    qrDesligado: !wahaConfigured,
  });

  /**
   * As abas de um canal com modelos: conectar e gerenciar modelos são tarefas
   * diferentes, e empilhá-las numa tela só faz a segunda sumir abaixo da dobra.
   * O cabeçalho vale para as duas abas e traz o controle ao lado.
   */
  const comModelos = (
    estaAba: "oficial" | "parceiro" | "graph",
    nomeDoTipo: string,
    rotuloDosModelos: string,
    conexao: ReactNode,
    modelos: ReactNode,
  ) => {
    const controle = (
      <TabsList>
        <TabsTrigger value="conexao">{t("Conexão")}</TabsTrigger>
        <TabsTrigger value="templates">{rotuloDosModelos}</TabsTrigger>
      </TabsList>
    );
    return (
      <Tabs
        value={sub}
        onValueChange={(v) => irPara(estaAba, v as SubDeConexoes)}
        className="flex flex-col gap-5"
      >
        {numero ? (
          <CabecalhoDoNumero canal={numero}>{controle}</CabecalhoDoNumero>
        ) : (
          <CabecalhoDoDetalhe
            icone="whatsapp"
            titulo={nomeDoTipo}
            // Enquanto a listagem não chega não dá para afirmar que não há canal.
            selos={sessoes ? <Badge variant="neutral">{t("Não conectado")}</Badge> : null}
          >
            {controle}
          </CabecalhoDoDetalhe>
        )}
        <TabsContent value="conexao" className="mt-0 flex flex-col gap-5">
          {/* O número deste canal, com as ações de número (renomear, proteção
              de envio, pausar, grupos, excluir), e embaixo a credencial dele. */}
          {numero ? (
            <ConnectionsClient
              wahaConfigured={wahaConfigured}
              moldura={{ aba: estaAba, canalId: numero.id, semCabecalho: true }}
            />
          ) : null}
          {conexao}
        </TabsContent>
        <TabsContent value="templates" className="mt-0">
          {modelos}
        </TabsContent>
      </Tabs>
    );
  };

  const simples = (icone: "telefone" | "voz", titulo: string, miolo: ReactNode) => (
    <div className="flex flex-col gap-5">
      <CabecalhoDoDetalhe icone={icone} titulo={titulo} />
      {miolo}
    </div>
  );

  // Rótulos pelo que o usuário RECONHECE, não pelo nome técnico do motor por
  // trás: ele sabe se leu um QR ou se tem conta na Meta; a sigla do provedor
  // não diz nada a quem instalou o sistema para vender. E a tela não pode
  // nomear provedor: o `lint:channels` reprova até em comentário.
  let detalhe: ReactNode;
  if (aba === "oficial") {
    // "Modelos da Meta", não "Modelos": a área Conversas já tem "Respostas
    // rápidas", que são os textos salvos pelo atendente. Dois conceitos com o
    // mesmo rótulo fazem o operador clicar no errado.
    detalhe = comModelos(
      "oficial",
      t("API Oficial (Meta)"),
      t("Modelos da Meta"),
      <CanalOficialClient naMoldura comNumero={!!numero} />,
      <TemplatesClient aoConectar={() => irPara("oficial", "conexao")} />,
    );
  } else if (aba === "parceiro") {
    // "Provedor parceiro" e não a marca: o rótulo da marca vem do servidor
    // (`lib/channels/connect`), porque a tela não pode nomear provider — e
    // porque no dia em que houver um segundo parceiro esta linha não muda.
    // Aqui fica o CONCEITO; lá dentro o miolo diz de quem se trata.
    detalhe = comModelos(
      "parceiro",
      t("Provedor parceiro"),
      t("Modelos do parceiro"),
      <CanalParceiroClient naMoldura comNumero={!!numero} />,
      <TemplatesParceiroClient />,
    );
  } else if (aba === "graph" && graphParceiro) {
    // O componente de modelos é o MESMO do outro parceiro, apontado para a
    // rota desta fonte. Editar e apagar valem aqui como lá: desde a #1734 o
    // alvo resolve o id da variante (nome + idioma) antes de falar com a
    // plataforma, então a tela apaga UMA tradução, não todas (#1728).
    detalhe = comModelos(
      "graph",
      graphParceiro.label,
      t("Modelos"),
      <CanalGraphParceiroClient naMoldura comNumero={!!numero} />,
      <TemplatesParceiroClient rota={rotaDeTemplates("graph")} />,
    );
  } else if (aba === "telefonia") {
    detalhe = simples("telefone", t("Telefone"), <TelefoniaClient />);
  } else if (aba === "sociais") {
    // As redes já trazem o próprio título, com o botão de atualizar ao lado.
    detalhe = <RedesSociaisClient />;
  } else if (aba === "voz") {
    detalhe = simples(
      "voz",
      t("Chamada de voz"),
      <CanalVozClient wacallsConfigured={wacallsConfigured} />,
    );
  } else {
    detalhe = (
      <ConnectionsClient
        wahaConfigured={wahaConfigured}
        moldura={{
          aba: "numeros",
          canalId: lugar.canal,
          pedidoDeConexao: pedidoDeQr,
          onPedidoAtendido: pedidoAtendido,
          onCriado: aoCriarNumero,
        }}
      />
    );
  }

  return (
    <>
      <MenuDeConectar opcoes={opcoes} noCabecalho />
      <MolduraDeConexoes
        acoes={<AcoesGerais transporteNoAr={wahaConfigured} />}
        detalheAberto={lugar.pedeDetalhe}
        lista={
          <ListaDeCanais
            aberta={linhaAberta(lugar, sessoes)}
            graphParceiro={graphParceiro}
            loja={loja}
            vozConfigurada={wacallsConfigured}
            rodape={<MenuDeConectar opcoes={opcoes} />}
          />
        }
      >
        {detalhe}
      </MolduraDeConexoes>
    </>
  );
}
