"use client";

/**
 * O detalhe ao lado da lista de empresas (base E, mestre e detalhe): os dados
 * cadastrais, as pessoas e os telefones da empresa escolhida, lidos da mesma
 * rota que a ficha (`GET /api/v1/companies/:id`). Só leitura: editar, enriquecer
 * e excluir continuam na ficha, que o botão "Abrir ficha" abre.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";

import type { TomDoSelo } from "./_moldura";

interface Detalhe {
  company: Record<string, unknown>;
  people: Array<Record<string, unknown>>;
  contacts: Array<Record<string, unknown>>;
}

/** O que a rota guarda em `enrichment_status`, em palavras de gente. */
const ROTULO_DO_ENRIQUECIMENTO = {
  pending: "Aguardando dados do CNPJ",
  processing: "Buscando dados do CNPJ",
  completed: "Dados do CNPJ completos",
  failed: "Falha ao buscar o CNPJ",
} as const;
type Enriquecimento = keyof typeof ROTULO_DO_ENRIQUECIMENTO;

const TOM_DO_ENRIQUECIMENTO: Record<Enriquecimento, TomDoSelo> = {
  pending: "neutral",
  processing: "info",
  completed: "success",
  failed: "error",
};

export function ehEnriquecimento(valor: string): valor is Enriquecimento {
  return valor in ROTULO_DO_ENRIQUECIMENTO;
}

/**
 * O selo de situação da empresa: a situação cadastral da Receita quando existe
 * (o texto vem de lá, como "ATIVA"), e o andamento do enriquecimento quando não.
 */
export function SeloDaSituacao({
  cadastral,
  enriquecimento,
}: {
  cadastral: string | null | undefined;
  enriquecimento: string | null | undefined;
}) {
  const t = useT();
  if (cadastral) {
    return <Badge variant={/^ativ/i.test(cadastral) ? "success" : "neutral"}>{cadastral}</Badge>;
  }
  if (!enriquecimento) return null;
  if (ehEnriquecimento(enriquecimento)) {
    return (
      <Badge variant={TOM_DO_ENRIQUECIMENTO[enriquecimento]}>
        {t(ROTULO_DO_ENRIQUECIMENTO[enriquecimento])}
      </Badge>
    );
  }
  return <Badge variant="neutral">{enriquecimento}</Badge>;
}

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

/** O formato do detalhe enquanto ele não chega: ocupa a altura dos dois cartões. */
export function EsqueletoDoPainel() {
  return (
    <div aria-busy className="flex flex-col gap-4">
      <Card className="min-h-[188px] space-y-3 p-5">
        <span className="ds-esqueleto block h-5 w-3/5 rounded-full" />
        <span className="ds-esqueleto block h-3 w-4/5 rounded-full" />
        <span className="ds-esqueleto block h-3 w-2/5 rounded-full" />
        <span className="ds-esqueleto block h-3 w-1/3 rounded-full" />
      </Card>
      <Card className="min-h-[132px] space-y-3 p-5">
        <span className="ds-esqueleto block h-4 w-1/4 rounded-full" />
        <span className="ds-esqueleto block h-10 w-full rounded-lg" />
      </Card>
    </div>
  );
}

export function PainelDaEmpresa({ id }: { id: string }) {
  const t = useT();
  // O detalhe guarda de qual empresa é: trocar de linha volta ao esqueleto sem
  // mostrar os dados da anterior.
  const [detalhe, setDetalhe] = useState<{ id: string; dados: Detalhe } | null>(null);
  const [falhou, setFalhou] = useState<string | null>(null);

  const carregar = useCallback(
    async (ativo: () => boolean) => {
      try {
        const res = await fetch(`/api/v1/companies/${id}`);
        const json = await res.json();
        if (!ativo()) return;
        if (res.ok) {
          setDetalhe({ id, dados: json.data });
          setFalhou(null);
        } else {
          setFalhou(id);
        }
      } catch {
        if (ativo()) setFalhou(id);
      }
    },
    [id],
  );

  useEffect(() => {
    let vivo = true;
    void carregar(() => vivo);
    return () => {
      vivo = false;
    };
  }, [carregar]);

  if (falhou === id) {
    return (
      <Card className="flex flex-col items-start gap-3 p-5" role="alert">
        <p className="text-sm">{t("Não foi possível carregar a empresa.")}</p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setFalhou(null);
            void carregar(() => true);
          }}
        >
          {t("Tentar de novo")}
        </Button>
      </Card>
    );
  }

  if (!detalhe || detalhe.id !== id) return <EsqueletoDoPainel />;

  const { company: c, people, contacts } = detalhe.dados;
  const nome = texto(c.trade_name) || texto(c.legal_name) || t("Empresa");
  const endereco = [c.street, c.number, c.district, c.city, c.state].filter(Boolean).join(", ");

  return (
    <div className="flex flex-col gap-4" data-testid="painel-da-empresa">
      <Card className="p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="ds-titulo-de-cartao min-w-0 break-words">{nome}</h3>
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link href={`/app/companies/${id}`}>{t("Abrir ficha")}</Link>
          </Button>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t("Razão social")}</dt>
          <dd className="break-words">{texto(c.legal_name) || "—"}</dd>
          <dt className="text-muted-foreground">CNPJ</dt>
          <dd className="tabular-nums">{texto(c.cnpj) || "—"}</dd>
          <dt className="text-muted-foreground">{t("Endereço")}</dt>
          <dd className="break-words">{endereco || "—"}</dd>
          <dt className="text-muted-foreground">{t("Situação")}</dt>
          <dd>
            <SeloDaSituacao
              cadastral={texto(c.registration_status)}
              enriquecimento={texto(c.enrichment_status)}
            />
            {!texto(c.registration_status) && !texto(c.enrichment_status) ? "—" : null}
          </dd>
        </dl>
        {texto(c.enrichment_status) === "completed" ? (
          <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
            {t("Dados públicos do CNPJ")}
          </p>
        ) : null}
      </Card>

      <Card className="p-5">
        <h3 className="ds-titulo-de-cartao">{t("Pessoas")}</h3>
        {people.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{t("Nenhuma pessoa vinculada.")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {people.map((p) => {
              const pessoa = p.people as { id: string; full_name: string } | null;
              if (!pessoa) return null;
              return (
                <li key={p.id as string}>
                  <Link
                    href={`/app/people/${pessoa.id}`}
                    className="flex min-h-11 items-center gap-3 rounded-lg py-2 hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  >
                    <AvatarDoContato nome={pessoa.full_name} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">
                        {pessoa.full_name}
                      </span>
                      {texto(p.job_title) ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {texto(p.job_title)}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {contacts.length > 0 ? (
        <Card className="p-5">
          <h3 className="ds-titulo-de-cartao">{t("Telefones")}</h3>
          <ul className="mt-2 divide-y divide-border text-sm">
            {contacts.map((ct) => (
              <li key={ct.id as string}>
                <Link
                  href={`/app/contacts/${ct.id as string}`}
                  className="flex min-h-11 flex-col justify-center rounded-lg py-2 hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <span className="tabular-nums">{texto(ct.phone_number) || "—"}</span>
                  {texto(ct.display_name) || texto(ct.name) ? (
                    <span className="text-xs text-muted-foreground">
                      {texto(ct.display_name) || texto(ct.name)}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
