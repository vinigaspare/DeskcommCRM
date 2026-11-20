"use client";
import { useT } from "@/hooks/i18n/useT";
import { Button } from "@/components/ui/button";
import { Sparkle } from "@/lib/ui/icons";
import { useDraftReply } from "@/hooks/inbox/useDraftReply";

interface Props {
  conversationId: string;
  onDraft: (text: string) => void;
  disabled?: boolean;
  /** Nautilus (interface nova): botão com o texto escrito, não só o ícone. */
  rotulado?: boolean;
}

/** Onda 5.1: botão "Sugerir resposta" — gera rascunho via agente publicado, sem enviar. */
export function DraftReplyButton({ conversationId, onDraft, disabled, rotulado = false }: Props) {
  const t = useT();
  const mutation = useDraftReply();

  if (rotulado) {
    return (
      // Base E: a pílula azul clara do desenho, com ícone e texto azuis em
      // negrito. Não é o botão principal da tela; é o gesto da IA. No computador
      // o fundo azul sai e volta no hover: ao lado do modo escolhido, que é
      // pílula azul clara, ele lia como uma segunda opção selecionada.
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="shrink-0 bg-accent-soft font-semibold text-accent hover:bg-accent-soft hover:brightness-95 lg:bg-transparent lg:hover:bg-accent-soft lg:hover:brightness-100"
        aria-busy={mutation.isPending}
        disabled={disabled || mutation.isPending}
        onClick={() => {
          mutation.mutate(conversationId, {
            onSuccess: (res) => onDraft(res.data.draft),
          });
        }}
      >
        <Sparkle size={16} aria-hidden />
        {mutation.isPending ? t("Escrevendo...") : t("Sugerir resposta")}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="h-9 w-9 shrink-0"
      aria-label={t("Sugerir resposta")}
      aria-busy={mutation.isPending}
      disabled={disabled || mutation.isPending}
      onClick={() => {
        mutation.mutate(conversationId, {
          onSuccess: (res) => onDraft(res.data.draft),
        });
      }}
    >
      <Sparkle size={18} weight={mutation.isPending ? "duotone" : "regular"} aria-hidden />
    </Button>
  );
}
