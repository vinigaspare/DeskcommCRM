"use client";
import { Button } from "@/components/ui/button";
import { Phone } from "@/lib/ui/icons";
import { useVoiceCall } from "@/components/voice/VoiceCallContext";
import { useVoiceSessionStatus } from "@/hooks/voice/useVoiceSessionStatus";
import { useT } from "@/hooks/i18n/useT";

interface Props {
  contactId: string;
  /** Contato sem telefone não tem pra onde ligar — o chamador já sabe disso. */
  hasPhone: boolean;
  /**
   * Na ficha do negócio o botão fica ao lado do "Eu ligo" (API4COM) e do "IA
   * liga": lá ele diz por onde a ligação sai e tem o tamanho dos vizinhos.
   */
  naFicha?: boolean;
}

/**
 * Botão "Ligar" do Customer 360 (spec §5.1). Só aparece quando a org pareou
 * chamada de voz — feature opt-in (§1.2), nunca ligada por padrão.
 */
export function DialButton({ contactId, hasPhone, naFicha = false }: Props) {
  const { data: sessionStatus } = useVoiceSessionStatus();
  const { call, startCall } = useVoiceCall();
  const t = useT();

  if (!sessionStatus?.configured || !sessionStatus.paired || !hasPhone) return null;

  const jaEmLigacao = !!call && call.status !== "ended";

  return (
    <Button
      variant="outline"
      size={naFicha ? "sm" : undefined}
      className="shrink-0"
      disabled={jaEmLigacao}
      onClick={() => void startCall(contactId)}
      data-testid={naFicha ? "ligar-pelo-whatsapp" : undefined}
    >
      <Phone size={naFicha ? 14 : 16} weight="bold" aria-hidden />
      <span>{jaEmLigacao ? t("Em ligação") : naFicha ? t("Ligar pelo WhatsApp") : t("Chamar")}</span>
    </Button>
  );
}
