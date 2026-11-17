"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/empty/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { FileText, UploadSimple } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { MolduraDoCadastro, type TomDoSelo } from "../companies/_moldura";

interface BatchRow {
  id: string;
  filename: string;
  status: string;
  total_rows: number;
  successful_rows: number;
  failed_rows: number;
  conflict_rows: number;
  created_at: string;
  completed_at: string | null;
}

/** O que a rota guarda em `status` do lote, em palavras de gente. */
export const ROTULO_DO_LOTE = {
  pending: "Na fila",
  processing: "Importando",
  completed: "Concluída",
  failed: "Falhou",
} as const;
type EstadoDoLote = keyof typeof ROTULO_DO_LOTE;

const TOM_DO_LOTE: Record<EstadoDoLote, TomDoSelo> = {
  pending: "neutral",
  processing: "info",
  completed: "success",
  failed: "error",
};

function ehEstadoDoLote(valor: string): valor is EstadoDoLote {
  return valor in ROTULO_DO_LOTE;
}

/** O selo do lote. Estado que a tela não conhece aparece como veio. */
export function SeloDoLote({ status }: { status: string }) {
  const t = useT();
  if (!ehEstadoDoLote(status)) return <Badge variant="neutral">{status}</Badge>;
  return <Badge variant={TOM_DO_LOTE[status]}>{t(ROTULO_DO_LOTE[status])}</Badge>;
}

const TIPOS_ACEITOS =
  ".csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";

export function ImportsListClient() {
  const t = useT();
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const campoDoArquivo = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/imports");
      const json = await res.json();
      setRows(Array.isArray(json.data) ? json.data : []);
    } catch {
      setRows([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload() {
    if (!file) return;
    setUploading(true);
    setMessage(null);
    const fd = new FormData();
    fd.set("file", file);
    const res = await fetch("/api/v1/imports", { method: "POST", body: fd });
    const json = await res.json();
    setUploading(false);
    if (!res.ok) {
      setMessage(json.error?.message ?? t("Falha na importação."));
      return;
    }
    setMessage(
      t("Lote processado") +
        `: ${json.data.successful_rows} ok, ${json.data.conflict_rows} conflitos, ${json.data.failed_rows} falhas.`,
    );
    setFile(null);
    if (campoDoArquivo.current) campoDoArquivo.current.value = "";
    void load();
  }

  return (
    <MolduraDoCadastro atual="importacoes">
      <h2 className="sr-only">{t("Importações")}</h2>

      {/* Soltar o arquivo aqui é o mesmo que escolhê-lo: o envio só acontece em "Importar". */}
      <Card className="p-3 sm:p-5">
        <div
          data-testid="area-de-importacao"
          onDragOver={(e) => {
            e.preventDefault();
            setArrastando(true);
          }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastando(false);
            const solto = e.dataTransfer.files?.[0];
            if (solto) setFile(solto);
          }}
          className={cn(
            "flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-8 text-center",
            "transition-colors duration-fast ease-out",
            arrastando ? "border-accent-500 bg-accent-soft" : "border-border-strong",
          )}
        >
          <UploadSimple aria-hidden className="size-10 text-accent-500" />
          <h3 className="text-2xl font-semibold tracking-tight">
            {t("Arraste um arquivo CSV ou XLSX")}
          </h3>
          <p className="max-w-md text-[15px] text-muted-foreground">
            {t("Com empresa, CNPJ, pessoa, cargo, telefone e e-mail.")}
          </p>
          <input
            ref={campoDoArquivo}
            type="file"
            aria-label={t("Arquivo")}
            accept={TIPOS_ACEITOS}
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          {/* A linha do arquivo escolhido tem altura reservada: a área não cresce ao escolher. */}
          <p className="flex min-h-6 max-w-full items-center gap-2 text-sm">
            {file ? (
              <>
                <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">{file.name}</span>
              </>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant={file ? "outline" : "primary"}
              onClick={() => campoDoArquivo.current?.click()}
            >
              {file ? t("Trocar arquivo") : t("Escolher arquivo")}
            </Button>
            {file ? (
              <Button
                type="button"
                carregando={uploading}
                disabled={uploading}
                onClick={() => void upload()}
              >
                {uploading ? t("Importando…") : t("Importar")}
              </Button>
            ) : null}
          </div>
        </div>
        {message ? (
          <p role="status" className="mt-3 rounded-xl bg-surface-elevated p-3 text-sm">
            {message}
          </p>
        ) : null}
      </Card>

      <Card className="overflow-hidden">
        <h3 className="ds-titulo-de-cartao px-5 pb-3 pt-5">{t("Importações")}</h3>
        {loading ? (
          <div aria-busy className="space-y-3 px-5 pb-5">
            {[0, 1, 2].map((i) => (
              <span key={i} className="ds-esqueleto block h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={UploadSimple}
            headline={t("Nenhuma importação ainda.")}
            subcopy={t("Envie a primeira planilha na área acima.")}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Arquivo")}</TableHead>
                <TableHead>{t("Data")}</TableHead>
                <TableHead numerico>{t("Linhas")}</TableHead>
                <TableHead numerico>{t("Sucesso")}</TableHead>
                <TableHead numerico>{t("Conflitos")}</TableHead>
                <TableHead numerico>{t("Falhas")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Link
                      className="font-medium text-accent underline-offset-4 hover:underline"
                      href={`/app/imports/${b.id}`}
                    >
                      {b.filename}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {new Date(b.created_at).toLocaleString()}
                  </TableCell>
                  <TableCell numerico>{b.total_rows}</TableCell>
                  <TableCell numerico>{b.successful_rows}</TableCell>
                  <TableCell numerico>{b.conflict_rows}</TableCell>
                  <TableCell numerico>{b.failed_rows}</TableCell>
                  <TableCell>
                    <SeloDoLote status={b.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </MolduraDoCadastro>
  );
}
