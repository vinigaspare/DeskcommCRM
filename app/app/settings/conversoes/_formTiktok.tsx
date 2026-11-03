"use client";

/**
 * A conexão do TikTok (Nautilus 5.7): código do pixel, token da Events API e
 * código de teste. Mesmo molde e mesma ação da conexão da Meta
 * (`updateAdPlatformConnection`, com `platform: "tiktok_ads"`): o token é
 * guardado cifrado e nunca volta para a tela.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { updateAdPlatformConnection } from "@/app/actions/settings/updateAdPlatformConnection";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import type { EstadoDaConexao } from "@/lib/conversoes/estado-da-conexao";

export function FormularioDoTiktok({ estado }: { estado: EstadoDaConexao }) {
  const t = useT();
  const router = useRouter();
  const [salvando, startTransition] = useTransition();
  const [pixel, setPixel] = useState(estado.datasetId ?? "");
  const [token, setToken] = useState("");
  const [codigoDeTeste, setCodigoDeTeste] = useState(estado.testEventCode ?? "");
  const [ligada, setLigada] = useState(estado.habilitada);

  const pixelValido = /^[A-Za-z0-9]{5,64}$/.test(pixel.trim());
  const podeSalvar = pixelValido && (estado.temToken || token.trim().length >= 20);

  function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    startTransition(async () => {
      const r = await updateAdPlatformConnection({
        platform: "tiktok_ads",
        dataset_id: pixel.trim(),
        access_token: token.trim() || undefined,
        test_event_code: codigoDeTeste.trim() || null,
        enabled: ligada,
      });
      if (r.ok) {
        setToken("");
        toast.success(t("Conexão do TikTok salva."));
        router.refresh();
        return;
      }
      toast.error(
        r.error === "mfa_required"
          ? t("Confirme a verificação em duas etapas para salvar.")
          : r.error === "cifra_indisponivel"
            ? t("Esta instalação está sem a chave de criptografia. Quem instalou o sistema precisa configurá-la.")
            : t("Não consegui salvar a conexão agora. Tente de novo."),
      );
    });
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text">TikTok</h2>
        <p className="text-sm text-text-muted">
          {t(
            "Quem chega do anúncio do TikTok e vira contato, agendamento ou venda é avisado ao TikTok, para ele achar mais gente parecida.",
          )}
        </p>
      </header>
      <form onSubmit={salvar} className="flex flex-col gap-5">
        <Field
          label={t("Código do pixel")}
          hint={t("No Gerenciador de Eventos do TikTok, em Eventos da web, no pixel do seu site.")}
          error={pixel.trim() && !pixelValido ? t("Só letras e números.") : undefined}
        >
          <Input value={pixel} onChange={(e) => setPixel(e.target.value)} placeholder="C1ABCDEF2GHIJ3KLMN4O" />
        </Field>
        <Field
          label={t("Token de acesso da Events API")}
          hint={t("Guardado criptografado. Ele nunca volta para esta tela depois de salvo.")}
        >
          <Input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={
              estado.temToken ? t("Gravado. Deixe em branco para manter.") : t("Cole o token gerado no pixel")
            }
          />
        </Field>
        <Field
          label={t("Código de teste (opcional)")}
          hint={t(
            "Enquanto preenchido, os eventos aparecem em Eventos de teste e não contam para a otimização. Apague quando terminar de conferir.",
          )}
        >
          <Input value={codigoDeTeste} onChange={(e) => setCodigoDeTeste(e.target.value)} placeholder="TEST12345" />
        </Field>
        <label className="flex items-center justify-between gap-3 rounded-md border border-border p-4 text-sm font-medium text-text">
          {t("Mandar eventos para o TikTok")}
          <Switch checked={ligada} onCheckedChange={setLigada} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={salvando || !podeSalvar}>
            {salvando ? t("Salvando...") : t("Salvar conexão")}
          </Button>
          {!podeSalvar ? (
            <span className="text-xs text-text-muted">{t("Preencha o código do pixel e o token para poder salvar.")}</span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
