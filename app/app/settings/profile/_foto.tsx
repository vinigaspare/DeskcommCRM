"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";

/**
 * Nautilus: a foto do perfil. Sobe na hora (não espera o "Salvar" do
 * formulário) e aparece no menu, no chat da equipe e para os colegas.
 */
export function CampoDaFoto({
  nome,
  fotoInicial,
}: {
  nome: string | null;
  fotoInicial: string | null;
}) {
  const t = useT();
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [foto, setFoto] = useState(fotoInicial);
  const [ocupado, setOcupado] = useState(false);

  async function pedir(metodo: "POST" | "DELETE", arquivo?: File) {
    setOcupado(true);
    try {
      let body: FormData | undefined;
      if (arquivo) {
        body = new FormData();
        body.append("file", arquivo);
      }
      const res = await fetch("/api/v1/perfil/foto", { method: metodo, body });
      const json = (await res.json().catch(() => null)) as {
        data?: { avatar_url: string | null };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        toast.error(json?.error?.message ?? t("Não consegui trocar a foto."));
        return;
      }
      setFoto(json.data.avatar_url);
      toast.success(metodo === "POST" ? t("Foto atualizada.") : t("Foto removida."));
      router.refresh();
    } catch {
      toast.error(t("Não consegui trocar a foto."));
    } finally {
      setOcupado(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  return (
    <Card className="max-w-xl p-6">
      <div className="flex items-center gap-4">
        <FotoDaPessoa nome={nome} url={foto} className="h-16 w-16 text-base" />
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("Foto")}</p>
          <p className="text-xs text-muted-foreground">
            {t("JPG ou PNG, até 2 MB. Aparece para a sua equipe.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={ocupado}
              onClick={() => entrada.current?.click()}
            >
              {foto ? t("Trocar foto") : t("Enviar foto")}
            </Button>
            {foto && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={ocupado}
                onClick={() => void pedir("DELETE")}
              >
                {t("Remover")}
              </Button>
            )}
          </div>
          <input
            ref={entrada}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            data-testid="arquivo-da-foto"
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              if (arquivo) void pedir("POST", arquivo);
            }}
          />
        </div>
      </div>
    </Card>
  );
}
