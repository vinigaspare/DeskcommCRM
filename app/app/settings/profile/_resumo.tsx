"use client";

/**
 * O Perfil no celular como no desenho aprovado (revisão visual de 18/11/2026):
 * a foto grande no centro, o nome e o e-mail embaixo e a lista de leitura
 * (Nome, Idioma, Fuso, Telefone do CRM). Tocar numa linha abre o formulário de
 * sempre, que no computador continua à vista.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { ResumoNoCelular } from "@/components/settings/ResumoNoCelular";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { IDIOMAS_VISIVEIS } from "@/lib/i18n/registro";
import { FUSOS_OFERECIDOS, cidadeDoFuso } from "@/lib/tempo/fusos";

import { NOME_DO_IDIOMA_NA_TELA } from "./_form";

interface EstadoDaLinha {
  linha: { ramal: string; situacao: "ativa" | "token_invalido" } | null;
}

export function ResumoDoPerfil({
  nome,
  email,
  foto,
  idioma,
  fuso,
  children,
}: {
  nome: string | null;
  email: string;
  foto: string | null;
  /** A preferência gravada; vazia quer dizer "segue a empresa". */
  idioma: string;
  fuso: string;
  children: ReactNode;
}) {
  const t = useT();
  // A mesma chave do cartão do telefone: uma consulta só.
  const estado = useQuery({
    queryKey: ["minha-linha"],
    queryFn: async () =>
      (await apiClient.get<{ data: EstadoDaLinha }>("/api/v1/voice/minha-linha")).data,
  });
  const linha = estado.data?.linha ?? null;
  const nomeDoIdioma =
    NOME_DO_IDIOMA_NA_TELA[idioma] ??
    IDIOMAS_VISIVEIS.find((i) => i.codigo === idioma)?.nomeNativo ??
    t("Seguir o idioma da empresa");
  const oferecido = FUSOS_OFERECIDOS.find((f) => f.codigo === fuso);
  return (
    <ResumoNoCelular
      topo={
        <div className="flex flex-col items-center gap-1 pt-2 text-center">
          <FotoDaPessoa
            nome={nome ?? email}
            url={foto}
            className="mb-2 h-20 w-20 [&>span]:text-[28px]"
          />
          {nome ? (
            <p className="text-[17px] leading-tight font-bold text-foreground">{nome}</p>
          ) : null}
          <p className="max-w-full truncate text-[15px] text-muted-foreground lg:text-sm">
            {email}
          </p>
        </div>
      }
      linhas={[
        { rotulo: t("Nome"), valor: nome ?? "" },
        { rotulo: t("Idioma"), valor: nomeDoIdioma },
        // "São Paulo", e não "America/Sao_Paulo": o rótulo da lista sem o país.
        {
          rotulo: t("Fuso"),
          valor: oferecido ? t(oferecido.rotulo).replace(/\s*\(.*\)$/, "") : cidadeDoFuso(fuso),
        },
        {
          rotulo: t("Telefone do CRM"),
          valor:
            linha?.situacao === "ativa" ? (
              <Badge variant="success" className="text-[13px]">
                {t("Ramal {ramal}").replace("{ramal}", linha.ramal)}
              </Badge>
            ) : (
              t("Não conectado")
            ),
        },
      ]}
    >
      {children}
    </ResumoNoCelular>
  );
}
