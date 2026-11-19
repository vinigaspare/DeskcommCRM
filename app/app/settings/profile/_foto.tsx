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
    // Revisão visual de 18/11/2026: a foto e dois secundários. O principal da
    // tela é o "Salvar" do cabeçalho; enviar a foto deixou de competir com ele.
    // Revisão de 19/11/2026: título em cima, como "Seus dados" e "Telefone"
    // logo abaixo, e a foto de 160px caiu para 80px (o cartão tinha 200px
    // de altura para um botão).
    <Card className="space-y-3 p-4 sm:p-5">
      <h3 className="ds-titulo-de-cartao">{t("Foto")}</h3>
      <div className="flex items-center gap-4">
        <FotoDaPessoa
          nome={nome}
          url={foto}
          // A inicial cresce com o círculo (o fundo da peça fixa 11px).
          className="h-20 w-20 shrink-0 [&>span]:text-[28px]"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="text-accent-700"
              carregando={ocupado}
              onClick={() => entrada.current?.click()}
            >
              {foto ? t("Trocar foto") : t("Enviar foto")}
            </Button>
            {foto && (
              <Button
                type="button"
                variant="outline"
                disabled={ocupado}
                onClick={() => void pedir("DELETE")}
              >
                {t("Remover")}
              </Button>
            )}
          </div>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t("JPG ou PNG, até 2 MB. Aparece para a sua equipe.")}
          </p>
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
