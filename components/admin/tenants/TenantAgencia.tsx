"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";

interface Estado {
  e_agencia: boolean;
  empresas: number;
}

/**
 * Nautilus 6.10: o dono da plataforma marca a empresa como agência. Marcada,
 * ela ganha o painel Agência e cria empresas de clientes a partir de um modelo.
 */
export function TenantAgencia({
  organizationId,
  readOnly,
}: {
  organizationId: string;
  readOnly?: boolean;
}) {
  const t = useT();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [gravando, setGravando] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiClient
      .get<{ data: Estado }>(`/api/v1/admin/tenants/${organizationId}/agencia`)
      .then((r) => vivo && setEstado(r.data))
      .catch(() => vivo && setEstado(null));
    return () => {
      vivo = false;
    };
  }, [organizationId]);

  async function trocar(valor: boolean) {
    setGravando(true);
    try {
      const r = await apiClient.put<{ data: Estado }>(
        `/api/v1/admin/tenants/${organizationId}/agencia`,
        { e_agencia: valor },
      );
      setEstado(r.data);
      toast.success(
        valor ? t("Empresa marcada como agência.") : t("A empresa deixou de ser agência."),
      );
    } catch (erro) {
      toast.error(erro instanceof ApiError ? erro.message : t("Não foi possível gravar."));
    } finally {
      setGravando(false);
    }
  }

  return (
    <Card className="space-y-3 p-4 sm:p-5" data-tenant-agencia>
      <h2 className="ds-titulo-de-cartao">{t("Agência")}</h2>
      <div className="flex items-start justify-between gap-3">
        <label htmlFor="e-agencia" className="block text-[15px] lg:text-sm">
          {t("Esta empresa é uma agência")}
          <span className="mt-1 block text-[13px] leading-snug text-muted-foreground">
            {t(
              "Ela passa a criar empresas de clientes a partir de um modelo e vê todas num painel. Desmarcar não apaga as empresas já criadas.",
            )}
          </span>
        </label>
        <Switch
          id="e-agencia"
          checked={estado?.e_agencia ?? false}
          disabled={readOnly || gravando || estado === null}
          onCheckedChange={trocar}
        />
      </div>
      {estado && estado.empresas > 0 && (
        <p className="text-[13px] text-muted-foreground">
          {estado.empresas} {t("empresas criadas por esta agência.")}
        </p>
      )}
    </Card>
  );
}
