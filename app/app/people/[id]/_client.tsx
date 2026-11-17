"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { useT } from "@/hooks/i18n/useT";

export function PersonDetailClient({ id }: { id: string }) {
  const t = useT();
  const [data, setData] = useState<{
    person: Record<string, unknown>;
    companies: Array<Record<string, unknown>>;
    contacts: Array<Record<string, unknown>>;
  } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/people/${id}`);
    const json = await res.json();
    if (res.ok) setData(json.data);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    // O esqueleto ocupa a altura da ficha que vai chegar.
    return (
      <div aria-busy className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <p role="status" className="sr-only">
          {t("Carregando…")}
        </p>
        <div className="min-h-[84px] space-y-2">
          <span className="ds-esqueleto block h-3 w-24 rounded-full" />
          <span className="ds-esqueleto block h-6 w-56 max-w-full rounded-full" />
          <span className="ds-esqueleto block h-3 w-40 rounded-full" />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="min-h-[120px] p-5" />
          <Card className="min-h-[120px] p-5" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <div className="min-w-0">
        <Link
          href="/app/people"
          className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 hover:underline lg:min-h-0"
        >
          ← {t("Pessoas")}
        </Link>
        <div className="flex items-center gap-3">
          <AvatarDoContato nome={data.person.full_name as string} className="size-12" />
          <div className="min-w-0">
            {/* O título da tela é o da casca ("Clientes"): o nome da pessoa é o da região. */}
            <h2 className="break-words text-2xl font-semibold tracking-tight">
              {data.person.full_name as string}
            </h2>
            <p className="break-all text-sm text-muted-foreground">
              {(data.person.email as string) || "—"}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-3 p-5">
          <h3 className="ds-titulo-de-cartao">{t("Empresas")}</h3>
          {data.companies.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Sem vínculo empresarial.")}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {data.companies.map((l) => {
                const co = l.companies as {
                  id: string;
                  trade_name?: string;
                  legal_name?: string;
                } | null;
                return (
                  <li key={l.id as string}>
                    {co ? (
                      <Link href={`/app/companies/${co.id}`} className="font-medium hover:underline">
                        {co.trade_name || co.legal_name || co.id}
                      </Link>
                    ) : (
                      "—"
                    )}
                    <div className="text-muted-foreground">{(l.job_title as string) || ""}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="space-y-3 p-5">
          <h3 className="ds-titulo-de-cartao">{t("Telefones (contacts)")}</h3>
          {data.contacts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Nenhum telefone vinculado.")}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {data.contacts.map((ct) => (
                <li key={ct.id as string}>
                  <Link href={`/app/contacts/${ct.id}`} className="font-medium tabular-nums hover:underline">
                    {(ct.phone_number as string) || "—"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
