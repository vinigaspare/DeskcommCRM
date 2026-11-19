"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { ApiSuccess } from "@/lib/api/wrappers";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { FORMA_DO_AJUSTE } from "@/lib/nautilus/esqueletos-de-ajuste";
import { CaretRight } from "@/lib/ui/icons";
import { MolduraDePropostas } from "./_moldura";

interface Config {
  enabled: boolean;
  default_valid_days: number;
  default_conditions: string | null;
  avisar_no_whatsapp?: boolean;
}

export function ProposalsSettingsClient() {
  const t = useT();
  const router = useRouter();
  const [cfg, setCfg] = useState<Config | null>(null);
  // O link "Modelos de proposta" segue o valor SALVO, não o do switch ainda não
  // salvo: `onCheckedChange` muta `cfg`, e um switch virado sem salvar levaria
  // a uma tela que a rota responde 404 (issue #1889).
  const [enabledSalvo, setEnabledSalvo] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    apiClient.get<ApiSuccess<Config>>("/api/v1/settings/proposals").then((res) => {
      setCfg(res.data);
      setEnabledSalvo(res.data.enabled);
    });
  }, []);

  async function salvar() {
    if (!cfg) return;
    setSalvando(true);
    try {
      await apiClient.patch("/api/v1/settings/proposals", cfg);
      setEnabledSalvo(cfg.enabled);
      // O menu (sidebar, ⌘K) vem do layout de `/app`, que não re-renderiza numa
      // navegação comum: sem isto, ligar não mostra a porta e desligar deixa um
      // link que leva a 404 até o F5.
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setSalvando(false);
    }
  }

  if (!cfg)
    return (
      <EsqueletoDeAjuste
        className="w-full"
        blocos={FORMA_DO_AJUSTE["/app/settings/tenant/proposals"]}
      />
    );

  return (
    <MolduraDePropostas atual="propostas">
      {/* Um salvar só para a tela inteira: vai no cabeçalho da casca. */}
      <NoCabecalho>
        <Button onClick={salvar} disabled={salvando}>
          {salvando ? t("Salvando…") : t("Salvar")}
        </Button>
      </NoCabecalho>

      <Card className="flex flex-col p-4 sm:p-5">
        <h3 className="ds-titulo-de-cartao pb-2">{t("Propostas comerciais")}</h3>
        <div className="flex min-h-11 items-center justify-between gap-4 py-3">
          <Label htmlFor="proposals_enabled">
            {t("Ligar propostas comerciais para esta organização")}
          </Label>
          <Switch
            id="proposals_enabled"
            checked={cfg.enabled}
            onCheckedChange={(v) => setCfg({ ...cfg, enabled: v })}
          />
        </div>
        <div className="flex items-start justify-between gap-4 border-t border-border py-3">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="proposals_avisar_whatsapp">
              {t("Avisar no WhatsApp da equipe quando a IA rascunhar uma proposta")}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t(
                "Usa o número configurado em Aviso no WhatsApp. Sem ele configurado e ligado, nada é enviado.",
              )}
            </p>
          </div>
          <Switch
            id="proposals_avisar_whatsapp"
            checked={cfg.avisar_no_whatsapp !== false}
            onCheckedChange={(v) => setCfg({ ...cfg, avisar_no_whatsapp: v })}
          />
        </div>
        {/* A porta dos modelos, numa linha do cartão (a fileira de cima saiu na
            revisão visual de 18/11/2026). Segue o valor SALVO (issue #1889). */}
        {enabledSalvo ? (
          <Link
            href="/app/settings/tenant/proposals/modelos"
            className="-mx-2 flex min-h-11 items-center justify-between gap-4 rounded-lg border-t border-border px-2 py-3 text-[15px] font-medium text-foreground transition-colors duration-fast hover:bg-surface-elevated/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:text-sm"
          >
            {t("Modelos de proposta")}
            <CaretRight size={16} aria-hidden className="shrink-0 text-neutral-400" />
          </Link>
        ) : null}
      </Card>

      <Card className="flex flex-col gap-4 p-4 sm:p-5">
        <h3 className="ds-titulo-de-cartao">{t("Padrões de cada proposta")}</h3>
        <div className="flex flex-col gap-1.5 sm:max-w-xs">
          <Label htmlFor="proposals_valid_days">{t("Validade padrão (dias)")}</Label>
          <Input
            id="proposals_valid_days"
            type="number"
            min={1}
            value={cfg.default_valid_days}
            onChange={(e) => setCfg({ ...cfg, default_valid_days: Number(e.target.value) })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="proposals_conditions">{t("Condições padrão")}</Label>
          <Textarea
            id="proposals_conditions"
            rows={4}
            value={cfg.default_conditions ?? ""}
            onChange={(e) => setCfg({ ...cfg, default_conditions: e.target.value || null })}
          />
        </div>
      </Card>
    </MolduraDePropostas>
  );
}
