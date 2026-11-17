"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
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

import { SeloDoLote } from "../_client";

export function ImportDetailClient({ id }: { id: string }) {
  const t = useT();
  const [batch, setBatch] = useState<Record<string, unknown> | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [onlyConflicts, setOnlyConflicts] = useState(false);

  const load = useCallback(async () => {
    const qs = onlyConflicts ? "?status=conflict" : "";
    const res = await fetch(`/api/v1/imports/${id}${qs}`);
    const json = await res.json();
    if (res.ok) {
      setBatch(json.data.batch);
      setRows(json.data.rows ?? []);
    }
  }, [id, onlyConflicts]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!batch) {
    return (
      <div aria-busy className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <p role="status" className="sr-only">
          {t("Carregando…")}
        </p>
        <div className="min-h-[84px] space-y-2">
          <span className="ds-esqueleto block h-3 w-24 rounded-full" />
          <span className="ds-esqueleto block h-6 w-64 max-w-full rounded-full" />
          <span className="ds-esqueleto block h-3 w-48 rounded-full" />
        </div>
        <Card className="min-h-[240px]" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <div className="min-w-0">
        <Link
          href="/app/imports"
          className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 hover:underline lg:min-h-0"
        >
          ← {t("Importações")}
        </Link>
        {/* O título da tela é o da casca ("Clientes"): o nome do arquivo é o da região. */}
        <h2 className="break-all text-2xl font-semibold tracking-tight">{batch.filename as string}</h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <SeloDoLote status={batch.status as string} /> {batch.successful_rows as number} {t("certas")} ·{" "}
          {batch.conflict_rows as number} {t("conflitos")} · {batch.failed_rows as number} {t("falhas")}
        </p>
      </div>

      <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-0">
        <input
          type="checkbox"
          className="size-4 accent-accent"
          checked={onlyConflicts}
          onChange={(e) => setOnlyConflicts(e.target.checked)}
        />
        {t("Só conflitos")}
      </label>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>{t("Status")}</TableHead>
              <TableHead>{t("Erro")}</TableHead>
              <TableHead>Company</TableHead>
              <TableHead>Person</TableHead>
              <TableHead>Contact</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id as string}>
                <TableCell>{r.row_number as number}</TableCell>
                <TableCell>{r.status as string}</TableCell>
                <TableCell className="max-w-xs truncate text-xs">{(r.error as string) || "—"}</TableCell>
                <TableCell className="font-mono text-xs">{(r.company_id as string)?.slice(0, 8) || "—"}</TableCell>
                <TableCell className="font-mono text-xs">{(r.person_id as string)?.slice(0, 8) || "—"}</TableCell>
                <TableCell className="font-mono text-xs">{(r.contact_id as string)?.slice(0, 8) || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
