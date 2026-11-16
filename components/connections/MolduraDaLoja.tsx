"use client";

/**
 * A moldura de Conexões vista da tela da loja (`/app/integrations/nuvemshop`).
 *
 * A loja mora dentro de Conexões, no grupo E-commerce: a página dela desenha a
 * MESMA moldura, com a linha da loja aberta, e o detalhe entra como filho. A
 * página é de servidor e não pode montar as opções do botão (são funções de um
 * módulo de cliente), então quem monta é esta casca, com o que a página manda.
 */
import type { ReactNode } from "react";

import { useT } from "@/hooks/i18n/useT";

import { AcoesGerais } from "./AcoesGerais";
import { ListaDeCanais } from "./ListaDeCanais";
import { MenuDeConectar, MolduraDeConexoes, opcoesDeConectar } from "./MolduraDeConexoes";
import type { EstadoDaLinha } from "./canais-da-lista";

export function MolduraDaLoja({
  transporteNoAr,
  vozConfigurada,
  graphParceiro,
  estado,
  children,
}: {
  transporteNoAr: boolean;
  vozConfigurada: boolean;
  graphParceiro: { label: string } | null;
  estado: EstadoDaLinha;
  children: ReactNode;
}) {
  const t = useT();
  const opcoes = opcoesDeConectar({ t, graphParceiro, comLoja: true });
  return (
    <>
      <MenuDeConectar opcoes={opcoes} noCabecalho />
      <MolduraDeConexoes
        // A faixa é a mesma de Conexões, mas abrir a loja não confere a saúde
        // dos números: isso é da tela deles.
        acoes={<AcoesGerais transporteNoAr={transporteNoAr} verificarAoAbrir={false} />}
        detalheAberto
        lista={
          <ListaDeCanais
            aberta="loja"
            graphParceiro={graphParceiro}
            loja={{ estado }}
            vozConfigurada={vozConfigurada}
            rodape={<MenuDeConectar opcoes={opcoes} />}
          />
        }
      >
        {children}
      </MolduraDeConexoes>
    </>
  );
}
