"use client";
/**
 * NAUTILUS: A EDIÇÃO DE UM RASCUNHO DE CAMPANHA DE E-MAIL — nome, remetente e
 * o e-mail (o mesmo editor da criação). O público e o ritmo seguem como foram
 * criados; para mudar o público, duplique a campanha.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEditarCampanha, type CampanhaDetalhada } from "@/hooks/campanhas/useCampanhas";
import { useDominiosDeEmail } from "@/hooks/email/useDominiosDeEmail";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft } from "@/lib/ui/icons";

import { EditorDeEmail, conteudoPronto, type ConteudoDoEmail } from "../../_components/EditorDeEmail";

export function EdicaoDeEmail({ id, campanha }: { id: string; campanha: CampanhaDetalhada }) {
  const t = useT();
  const router = useRouter();
  const salvar = useEditarCampanha(id);
  const dominios = useDominiosDeEmail(true);
  const [nome, setNome] = useState(campanha.name);
  const [dominioId, setDominioId] = useState(campanha.email_dominio_id ?? "");
  const [remetente, setRemetente] = useState(campanha.email_remetente ?? "contato");
  const [nomeRemetente, setNomeRemetente] = useState(campanha.email_nome ?? "");
  const [conteudo, setConteudo] = useState<ConteudoDoEmail>({
    formato: campanha.email_formato ?? "simples",
    assunto: campanha.email_assunto ?? "",
    preCabecalho: campanha.email_pre_cabecalho ?? "",
    texto: campanha.message_body ?? "",
    html: campanha.email_html ?? "",
  });
  const dominio = (dominios.data ?? []).find((d) => d.id === dominioId);
  const remetenteValido = /^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$/.test(remetente.trim().toLowerCase());
  const pode = nome.trim() !== "" && dominioId !== "" && remetenteValido && conteudoPronto(conteudo);

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4" data-testid="editar-campanha">
      <div>
        <Link
          href="/app/campaigns"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline lg:min-h-0"
        >
          <CaretLeft size={14} aria-hidden />
          {t("Campanhas")}
        </Link>
      </div>
      <h2 className="ds-titulo-de-cartao text-foreground">{t("Editar campanha de e-mail")}</h2>
      <Card className="space-y-3 p-5">
        <div className="space-y-2">
          <Label htmlFor="nome">{t("Nome da campanha")}</Label>
          <Input id="nome" value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="dominio">{t("Domínio de envio")}</Label>
            <select
              id="dominio"
              className="h-11 w-full rounded-md border border-border bg-surface px-3 text-sm lg:h-9"
              value={dominioId}
              onChange={(e) => setDominioId(e.target.value)}
            >
              {(dominios.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.dominio}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="remetente">{t("Endereço do remetente")}</Label>
            <div className="flex items-center gap-1">
              <Input id="remetente" value={remetente} onChange={(e) => setRemetente(e.target.value)} />
              <span className="shrink-0 text-sm text-muted-foreground">@{dominio?.dominio ?? "…"}</span>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="nome-remetente">{t("Nome que aparece (opcional)")}</Label>
            <Input id="nome-remetente" value={nomeRemetente} maxLength={80} onChange={(e) => setNomeRemetente(e.target.value)} />
          </div>
        </div>
      </Card>
      <Card className="p-5">
        <EditorDeEmail valor={conteudo} onChange={setConteudo} nomeDaEmpresa={nomeRemetente.trim() || t("Sua empresa")} />
      </Card>
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" onClick={() => router.push(`/app/campaigns/${id}`)}>
          {t("Cancelar")}
        </Button>
        <Button
          disabled={!pode || salvar.isPending}
          onClick={async () => {
            await salvar.mutateAsync({
              name: nome.trim(),
              message_body: conteudo.formato === "simples" ? conteudo.texto.trim() : null,
              email: {
                dominio_id: dominioId,
                remetente: remetente.trim().toLowerCase(),
                nome: nomeRemetente.trim() || null,
                assunto: conteudo.assunto.trim(),
                pre_cabecalho: conteudo.preCabecalho.trim() || null,
                formato: conteudo.formato,
                html: conteudo.formato === "html" ? conteudo.html : null,
              },
            });
            router.push(`/app/campaigns/${id}`);
          }}
        >
          {salvar.isPending ? t("Salvando…") : t("Salvar")}
        </Button>
      </div>
    </div>
  );
}
