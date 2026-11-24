"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { CustomFieldsEditor } from "@/components/contacts/CustomFieldsEditor";
import { Button } from "@/components/ui/button";
import { usePaisDaOrgAtiva } from "@/hooks/auth/AuthProvider";
import { useUpdateContact } from "@/hooks/contacts/useUpdateContact";
import { useT } from "@/hooks/i18n/useT";
import { useDefaultPipeline } from "@/hooks/pipelines/useDefaultPipeline";
import { camposDoContatoParaMostrar } from "@/lib/contacts/campos-do-contato-no-negocio";
import { camposDoFunil, camposPorEscopo } from "@/lib/leads/campos-do-funil";
import { camposQueMudaram, mensagemDaRecusa, recusasDePadrao } from "@/lib/leads/padrao-do-campo";
import { perfilDoPais } from "@/lib/legal/perfil-do-pais";
import { contactPatchSchemaDoPais, type ContactPatch } from "@/lib/schemas/contacts";
import type { CustomFieldDef } from "@/lib/schemas/settings";
import type { Contact } from "@/lib/types/contacts";

interface Props {
  contato: Contact;
  /**
   * Quem pode gravar: `agent`+ e fora do suporte só-leitura — a MESMA régua do
   * `PATCH /api/v1/contacts/[id]` (`requireRole("agent")` + `requireSupportWrite`).
   * Sem a prop, só leitura: a tela não oferece o que a escrita recusaria.
   */
  podeEditar?: boolean;
}

/**
 * OS CAMPOS DO CONTATO NO CARD DO NEGÓCIO.
 *
 * ─── De onde vêm as DEFINIÇÕES ──────────────────────────────────────────────
 *
 * Do funil PADRÃO da organização, nunca do funil do card. O campo de escopo
 * `contato` (#2791) é declarado no funil padrão — é de lá que a ficha do contato
 * os lê (`app/app/contacts/[id]/_client.tsx`, pelo mesmo `useDefaultPipeline`) —
 * e o card pode estar em QUALQUER funil. Ler do funil do card mostraria os
 * campos só quando o card estivesse no padrão, que é justamente o defeito que a
 * equipe vinda do GoHighLevel relatou como "os campos sumiram".
 *
 * ─── De onde vêm os VALORES, e para onde vão ────────────────────────────────
 *
 * De `contacts.custom_fields`, o contato que o dossiê já carregou
 * (`useContact`). A gravação é a MESMA da ficha do contato: `PATCH
 * /api/v1/contacts/[id]` com o `custom_fields` INTEIRO (o PATCH substitui o
 * mapa — é assim que apagar um valor chega ao banco), validado antes pela régua
 * do padrão (#2730) sobre o DIFF e pelo `contactPatchSchemaDoPais`. Nenhuma rota
 * nova: papel, isolamento por organização, suporte e auditoria são os da rota.
 *
 * O rascunho guarda só o que a pessoa MUDOU, e o mapa enviado é o gravado mais
 * recente com as mudanças por cima: um valor que outra tela (ou a IA) gravou
 * enquanto o card estava aberto, num campo que a pessoa não tocou, não é
 * sobrescrito pelo estado velho. Os links (`link_*`), que moram no mesmo mapa e
 * são editados na aba ao lado, viajam intactos pelo mesmo motivo.
 *
 * Sem campo de contato declarado, nada é desenhado — nem título.
 */
export function CamposDoContatoNoNegocio({ contato, podeEditar = false }: Props) {
  const padrao = useDefaultPipeline(true);
  const settings = padrao.data?.pipeline.settings ?? null;
  const definicoes = useMemo(() => camposPorEscopo(camposDoFunil(settings), "contato"), [settings]);
  if (definicoes.length === 0) return null;
  // `key`: trocar de contato (o dossiê reaproveitado para outro negócio) não
  // pode carregar o rascunho de um contato para o outro.
  return (
    <FormularioDosCampos
      key={contato.id}
      contato={contato}
      definicoes={definicoes}
      podeEditar={podeEditar && !contato.is_anonymized}
    />
  );
}

function FormularioDosCampos({
  contato,
  definicoes,
  podeEditar,
}: {
  contato: Contact;
  definicoes: CustomFieldDef[];
  podeEditar: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const atualizar = useUpdateContact(contato.id);
  const perfil = perfilDoPais(usePaisDaOrgAtiva());
  const [edicoes, setEdicoes] = useState<Record<string, unknown>>({});
  const [mostrarVazios, setMostrarVazios] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const gravados = contato.custom_fields ?? {};
  // O objeto INTEIRO vai ao editor: o valor de um campo escondido por
  // `mostrar_quando` segue dentro do estado e viaja no save (#2728).
  const customFields = { ...gravados, ...edicoes };
  const mudou = camposQueMudaram(customFields, gravados);
  const sujo = Object.keys(mudou).length > 0;
  const { campos, vazios } = camposDoContatoParaMostrar(
    definicoes,
    gravados,
    customFields,
    new Set(Object.keys(edicoes)),
    mostrarVazios,
  );

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!podeEditar || !sujo) return;
    setErro(null);
    // A MESMA régua do servidor, julgando só o que mudou (#2730/#2814): campo
    // que a pessoa não tocou não recusa a gravação.
    const recusas = recusasDePadrao(definicoes, mudou);
    if (recusas.length > 0) {
      setErro(mensagemDaRecusa(recusas[0]!, t));
      return;
    }
    const parsed = contactPatchSchemaDoPais(perfil).safeParse({ custom_fields: customFields });
    if (!parsed.success) {
      setErro(parsed.error.issues[0]?.message ?? t("Dados inválidos"));
      return;
    }
    try {
      await atualizar.mutateAsync(parsed.data as ContactPatch);
      // Só limpa o rascunho DEPOIS de reler o contato: limpar antes mostraria o
      // valor velho por um instante, como se a gravação não tivesse pegado.
      await qc.invalidateQueries({ queryKey: ["contact", contato.id] });
      setEdicoes({});
      toast.success(t("Campos do contato salvos."));
    } catch {
      // `useUpdateContact` já mostra o erro da API; aqui só não deixar a
      // rejeição escapar como erro não tratado.
    }
  }

  return (
    <form
      onSubmit={salvar}
      className="mt-3 space-y-3 border-t border-border pt-3"
      data-testid="campos-do-contato-no-negocio"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p className="text-[11px] font-medium tracking-wide text-text-muted uppercase">
          {t("Campos do contato")}
        </p>
        {vazios > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11 px-2 text-xs text-text-muted hover:text-text lg:h-7 lg:min-h-0"
            aria-pressed={mostrarVazios}
            onClick={() => setMostrarVazios((v) => !v)}
          >
            {mostrarVazios
              ? t("Esconder campos vazios")
              : t("Mostrar campos vazios ({n})").replace("{n}", String(vazios))}
          </Button>
        )}
      </div>
      <p className="text-xs text-text-muted">
        {t("Ficam na ficha do contato e valem para todos os negócios dele.")}
      </p>
      {campos.length === 0 ? (
        <p className="text-xs text-text-muted">{t("Nenhum campo do contato preenchido.")}</p>
      ) : (
        <CustomFieldsEditor
          fields={campos}
          mode="contact"
          value={customFields}
          // O editor devolve o mapa inteiro a cada tecla; o rascunho guarda só
          // a diferença para o gravado.
          onChange={(next) => setEdicoes(camposQueMudaram(next, gravados))}
          disabled={!podeEditar || atualizar.isPending}
        />
      )}
      {erro && (
        <p role="alert" className="text-sm text-error-fg">
          {erro}
        </p>
      )}
      {podeEditar && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            size="sm"
            className="min-h-11 lg:min-h-0"
            disabled={!sujo || atualizar.isPending}
          >
            {atualizar.isPending ? t("Salvando…") : t("Salvar campos do contato")}
          </Button>
          {sujo && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-h-11 lg:min-h-0"
              disabled={atualizar.isPending}
              onClick={() => {
                setEdicoes({});
                setErro(null);
              }}
            >
              {t("Descartar alterações")}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
