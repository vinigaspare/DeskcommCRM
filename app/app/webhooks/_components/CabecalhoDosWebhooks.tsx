"use client";
import { useT } from "@/hooks/i18n/useT";

/**
 * O nome da região para leitor de tela. O título visível ("Divulgar") e as abas
 * da área são da casca, então aqui não há `<h1>` nem subtítulo solto: só o
 * `<h2>` escondido que diz que esta parte são as automações.
 */
export function CabecalhoDosWebhooks() {
  const t = useT();
  return <h2 className="sr-only">{t("Automações")}</h2>;
}
