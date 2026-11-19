"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { useFormularioAbertoNoCelular } from "@/components/settings/ResumoNoCelular";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateProfile } from "@/app/actions/settings/updateProfile";
import { useT } from "@/hooks/i18n/useT";
import { IDIOMAS_VISIVEIS } from "@/lib/i18n/registro";
import { profileSchema, SEM_PREFERENCIA_DE_IDIOMA, type Locale } from "@/lib/schemas/settings";
import { FUSOS_OFERECIDOS, cidadeDoFuso } from "@/lib/tempo/fusos";

// A mesma lista de toda tela de fuso (ver `lib/tempo/fusos.ts`), com o nome da
// cidade na tela e o código só no valor gravado (revisão visual de 18/11/2026:
// a tela mostrava o código cru do fuso).

/** O nome que a tela mostra para o idioma, quando o do registro é abreviado. */
/** O nome do idioma na tela: o nome nativo do registro (o lote 2 tirou o "(BR)" de lá). */
export const NOME_DO_IDIOMA_NA_TELA: Readonly<Record<string, string>> = {};

/** Liga o botão do cabeçalho ao formulário, que fica em outro ponto da árvore. */
const ID_DO_FORMULARIO = "form-do-perfil";

interface Props {
  email: string;
  initialFullName: string | null;
  /** Não se edita mais aqui: a foto tem campo próprio (`_foto.tsx`). */
  initialAvatarUrl: string | null;
  initialLocale: Locale | typeof SEM_PREFERENCIA_DE_IDIOMA;
  initialTimezone: string;
}

export function ProfileForm({ email, initialFullName, initialLocale, initialTimezone }: Props) {
  const t = useT();
  const formularioAberto = useFormularioAbertoNoCelular();
  const [fullName, setFullName] = useState(initialFullName ?? "");
  const [locale, setLocale] = useState<Locale | typeof SEM_PREFERENCIA_DE_IDIOMA>(initialLocale);
  const [timezone, setTimezone] = useState(initialTimezone);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = profileSchema.safeParse({
      full_name: fullName || null,
      locale,
      timezone,
    });
    if (!parsed.success) {
      toast.error(t("Dados inválidos."));
      return;
    }
    startTransition(async () => {
      const r = await updateProfile(parsed.data);
      if (!r.ok) {
        toast.error(`${t("Erro")}: ${r.error}`);
        return;
      }
      // O idioma mudou: recarga inteira, e não `router.refresh()`. O Router
      // Cache do cliente guarda o layout de `/app` já montado no idioma velho,
      // e o `refresh` é assíncrono: medido no antigo seletor do topo, a
      // primeira navegação depois da troca ainda vinha no idioma anterior. Desde
      // o lote 4 da revisão visual este campo é a porta da troca de idioma.
      if (locale !== initialLocale) {
        window.location.reload();
        return;
      }
      toast.success(t("Perfil atualizado."));
    });
  }

  return (
    <form id={ID_DO_FORMULARIO} onSubmit={handleSubmit}>
      {/* O único salvar da tela mora no cabeçalho da casca. Fica fora do
          <form> na árvore, então se liga a ele pelo atributo `form`. */}
      <NoCabecalho>
        {/* No celular, só com o formulário aberto: com a lista de leitura na
            tela o botão salvava campos que a pessoa não via (19/11/2026). */}
        <Button
          type="submit"
          form={ID_DO_FORMULARIO}
          carregando={isPending}
          className={formularioAberto ? undefined : "max-md:hidden"}
        >
          {isPending ? t("Salvando…") : t("Salvar")}
        </Button>
      </NoCabecalho>
      <Card className="space-y-4 p-4 sm:p-5">
        <h3 className="ds-titulo-de-cartao">{t("Seus dados")}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="full_name">{t("Nome")}</Label>
            <Input
              id="full_name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={120}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{t("E-mail")}</Label>
            <Input id="email" value={email} disabled />
            <p className="text-[13px] text-muted-foreground">{t("Trocar e-mail em breve")}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="locale">{t("Idioma")}</Label>
            <Select value={locale} onValueChange={(v) => setLocale(v as Locale)}>
              <SelectTrigger id="locale">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_PREFERENCIA_DE_IDIOMA}>
                  {t("Seguir o idioma da empresa")}
                </SelectItem>
                {/* A lista vem do registro, e só com o que o nível deixa
                    aparecer. Oferecer um idioma que não muda a tela é prometer
                    o que ela não cumpre — `en-US` saiu por isso, e um idioma
                    em construção fica fora pela mesma razão. */}
                {IDIOMAS_VISIVEIS.map(({ codigo, nomeNativo }) => (
                  <SelectItem key={codigo} value={codigo}>
                    {NOME_DO_IDIOMA_NA_TELA[codigo] ?? nomeNativo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="timezone">{t("Fuso horário")}</Label>
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger id="timezone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {/* Fuso gravado que a lista não oferece continua escolhido, com o nome da cidade. */}
                {FUSOS_OFERECIDOS.some((f) => f.codigo === timezone) ? null : (
                  <SelectItem value={timezone}>{cidadeDoFuso(timezone)}</SelectItem>
                )}
                {FUSOS_OFERECIDOS.map((f) => (
                  <SelectItem key={f.codigo} value={f.codigo}>
                    {t(f.rotulo)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>
    </form>
  );
}
