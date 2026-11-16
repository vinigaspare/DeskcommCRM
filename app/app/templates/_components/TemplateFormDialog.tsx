"use client";

import { useT } from "@/hooks/i18n/useT";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GrupoDeRespostas, MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { CamposDaResposta, ChavesDaResposta } from "./CamposDaResposta";
import { useFormularioDaResposta } from "./useFormularioDaResposta";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canShare: boolean;
  template?: MessageTemplate | null;
  /**
   * Os grupos da organização (#3245). Vazio = o recurso não existe para esta
   * empresa, e o campo de grupo NEM APARECE — o "opcional" chega até o
   * formulário: quem nunca criou grupo vê o formulário de sempre.
   */
  grupos?: GrupoDeRespostas[];
}

/**
 * O FORMULÁRIO DA RESPOSTA RÁPIDA EM JANELA.
 *
 * Desde a base E (Etapa 3) a tela `/app/templates` NÃO abre mais esta janela: o
 * editor ocupa a tela no lugar da biblioteca (`EditorDaResposta`). A janela
 * continua aqui porque é por ela que os testes do formulário entram
 * (`tests/unit/resposta-rapida-*.test.tsx`), e ela desenha os MESMOS campos
 * sobre a MESMA lógica do editor: `CamposDaResposta` e
 * `useFormularioDaResposta`. A história das regras (#2526, #2833, #3009, #3282)
 * está no cabeçalho do hook.
 */
export function TemplateFormDialog({ open, onOpenChange, canShare, template, grupos = [] }: Props) {
  const t = useT();
  const f = useFormularioDaResposta({
    ativo: open,
    canShare,
    template,
    aoConcluir: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{f.isEdit ? t("Editar resposta rápida") : t("Nova resposta rápida")}</DialogTitle>
          <DialogDescription>
            {t("Respostas rápidas: o texto cai no campo de escrever da conversa; a imagem e o áudio entram na fila de anexos, com prévia, e você revisa antes de enviar.")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={f.onSubmit} className="space-y-4">
          <CamposDaResposta f={f} grupos={grupos} />
          <ChavesDaResposta f={f} canShare={canShare} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancelar")}
            </Button>
            <Button type="submit" disabled={f.pending || f.estourou}>
              {f.isEdit ? t("Salvar") : t("Criar resposta rápida")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
