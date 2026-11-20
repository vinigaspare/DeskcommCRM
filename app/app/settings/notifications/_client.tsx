"use client";

import { useT } from "@/hooks/i18n/useT";

import { useState, useSyncExternalStore } from "react";

import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useNotificationPermission } from "@/hooks/notifications/useNotificationPermission";
import {
  ehMotivoDoAparelho,
  encerrarPushDesteAparelho,
  pushNaoEntrega,
  syncPushSubscription,
  type ResultadoDaInscricao,
} from "@/lib/notifications/push_client";
import {
  NOTIFY_UI_CATEGORIES,
  assinarPrefs,
  getPrefsSnapshot,
  getPrefsSnapshotDoServidor,
  gravarCanal,
  pushEfetivo,
  type NotifyCategory,
  type NotifyChannelPref,
} from "@/lib/notifications/prefs";

/** A célula do nome do aviso: respiro do cartão (base E). */
const CELULA = "py-3 pr-2 pl-4 align-middle sm:pl-5";
/**
 * A célula de um canal. O `px-4` é medida, não gosto: o interruptor tem 36 px e
 * a área de toque dele passa 14 px de cada lado no celular, então colunas mais
 * juntas que 64 px fariam um interruptor roubar o toque do vizinho.
 */
const CELULA_DO_CANAL = "px-4 py-3 text-center align-middle";

const LABELS: Record<NotifyCategory, string> = {
  message: "Nova mensagem",
  lead_assigned: "Lead atribuído a você",
  lead_won: "Lead ganho",
  lead_lost: "Lead perdido",
  mention: "Você foi mencionado",
  call_inbound: "Ligação recebida",
};

export function NotificationPrefsClient() {
  const t = useT();
  const { permission, request } = useNotificationPermission();
  const prefs = useSyncExternalStore(assinarPrefs, getPrefsSnapshot, getPrefsSnapshotDoServidor);
  const denied = permission === "denied";
  const unsupported = permission === "unsupported";
  // A inscrição que não pegou (issues #3116 e #3164). `null` = nada a dizer.
  const [recusaDoPush, setRecusaDoPush] = useState<ResultadoDaInscricao | null>(null);

  /**
   * A FRASE, POR CAUSA (issue #3164).
   *
   * O `ignorado` cobria caminhos que NÃO se parecem, e um texto só para todos
   * mentiria em pelo menos um: "o servidor recusou" para quem está sem internet,
   * "alguma coisa falhou" para quem precisa saber se o problema é do navegador,
   * do aparelho ou da instalação. Cada causa tem a sua frase — a pessoa só
   * consegue resolver sabendo qual é.
   *
   * `sem_vapid` devolve `null` de propósito (#3157): a página já mostra, acima
   * desta tabela, o cartão "Nesta instalação, os avisos só aparecem com o site
   * aberto", com o porquê e como conseguir as chaves. Uma segunda frase aqui
   * repetiria aquela.
   */
  function textoDaInscricao(r: ResultadoDaInscricao): string | null {
    if (r.situacao === "sem_rede")
      return t(
        "Não consegui falar com o servidor, então este aparelho não foi inscrito: confira a internet e ligue o Push de novo.",
      );
    if (r.situacao === "recusado")
      return t(
        "O servidor recusou a inscrição deste aparelho, então os avisos não vão chegar: o interruptor de Push voltou a ficar desligado.",
      );
    if (r.situacao !== "ignorado" || !ehMotivoDoAparelho(r.motivo)) return null;
    switch (r.motivo) {
      case "sem_service_worker":
        return t(
          "Este navegador não registrou o service worker dos avisos: com o site fechado, este aparelho não recebe aviso.",
        );
      case "sem_vapid":
        return null;
      case "inscricao_incompleta":
        return t(
          "O navegador não devolveu os dados completos da inscrição de Push deste aparelho, então os avisos não vão chegar: o interruptor voltou a ficar desligado.",
        );
      case "navegador_recusou":
        return t(
          "O navegador recusou criar a inscrição de Push deste aparelho, então os avisos não vão chegar: o interruptor voltou a ficar desligado.",
        );
    }
  }

  async function onToggle(category: NotifyCategory, channel: NotifyChannelPref, on: boolean) {
    if (channel === "push" && on) {
      if (permission !== "granted") {
        const next = await request();
        if (next !== "granted") return;
      }
    }
    gravarCanal(category, channel, on);
    // O push de mensagem é o interruptor do aparelho (`pushEfetivo`).
    if (category === "message" && channel === "push") {
      if (!on) {
        setRecusaDoPush(null);
        await encerrarPushDesteAparelho();
        return;
      }
      const resultado = await syncPushSubscription();
      // ⚠️ DIZER e DESLIGAR são decisões separadas (#3157). Quem decide se o
      // interruptor volta a desligar é `pushNaoEntrega`, pela CAUSA: o servidor
      // ou o navegador recusou a inscrição → desliga. Falta de VAPID ou de
      // service worker → a frase diz o que não vai chegar, e o interruptor
      // fica ligado, porque o aviso com a aba aberta não depende deles
      // (ver `MOTIVOS_QUE_DESLIGAM` em `push_client.ts`).
      if (pushNaoEntrega(resultado)) gravarCanal("message", "push", false);
      setRecusaDoPush(resultado && textoDaInscricao(resultado) ? resultado : null);
    }
  }

  return (
    <Card>
      <table className="w-full text-sm">
        <thead className="border-b border-border">
          <tr>
            <th className={cn(CELULA, "text-left font-semibold")}>{t("Categoria")}</th>
            {/* Os canais com nome de gente, como no desenho (eram Email, In-app e
                Push). O e-mail ainda não sai, então no celular a coluna dele
                some: sobra um interruptor por aviso, como na lista do desenho. */}
            {/* `whitespace-nowrap`: "No app" quebrava em duas linhas no celular. */}
            <th className={cn(CELULA_DO_CANAL, "font-semibold whitespace-nowrap max-sm:hidden")}>
              {t("E-mail")}
            </th>
            <th className={cn(CELULA_DO_CANAL, "font-semibold whitespace-nowrap")}>
              {t("No app")}
            </th>
            <th className={cn(CELULA_DO_CANAL, "font-semibold whitespace-nowrap")}>
              {t("Celular")}
            </th>
          </tr>
        </thead>
        <tbody>
          {NOTIFY_UI_CATEGORIES.map((cat) => (
            <tr key={cat} className="border-b border-border last:border-0">
              <td className={cn(CELULA, "font-medium")}>
                {t(LABELS[cat])}
                {cat === "message" && denied ? (
                  <p className="mt-1 text-xs font-normal text-muted-foreground">
                    {t(
                      "O navegador bloqueou as notificações. Libere-as nas configurações do site e recarregue.",
                    )}
                  </p>
                ) : null}
                {cat === "message" && recusaDoPush !== null ? (
                  <div
                    className={`mt-1 text-xs font-normal ${pushNaoEntrega(recusaDoPush) ? "text-destructive" : "text-muted-foreground"}`}
                    data-testid="push-recusado"
                    data-motivo={
                      recusaDoPush.situacao === "ignorado"
                        ? recusaDoPush.motivo
                        : recusaDoPush.situacao
                    }
                    role={pushNaoEntrega(recusaDoPush) ? "alert" : "status"}
                  >
                    <p>{textoDaInscricao(recusaDoPush)}</p>
                    {recusaDoPush.situacao === "recusado" && recusaDoPush.motivo ? (
                      <p className="mt-0.5">{recusaDoPush.motivo}</p>
                    ) : null}
                  </div>
                ) : null}
              </td>
              <td className={cn(CELULA_DO_CANAL, "max-sm:hidden")}>
                <Switch checked={false} disabled aria-label={`${t(LABELS[cat])} via email`} />
              </td>
              <td className={CELULA_DO_CANAL}>
                <Switch
                  checked={prefs[cat].in_app}
                  onCheckedChange={(on) => void onToggle(cat, "in_app", on)}
                  aria-label={`${t(LABELS[cat])} via in_app`}
                />
              </td>
              <td className={CELULA_DO_CANAL}>
                <Switch
                  checked={pushEfetivo(prefs, cat, "push")}
                  disabled={denied || unsupported || (cat !== "message" && !prefs.message.push)}
                  onCheckedChange={(on) => void onToggle(cat, "push", on)}
                  aria-label={`${t(LABELS[cat])} via push`}
                  data-testid={
                    cat === "message"
                      ? prefs.message.push
                        ? "alerts-toggle"
                        : "alerts-enable"
                      : undefined
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* A coluna E-mail aparece desligada e travada em toda linha; sem esta
          nota ela parecia defeito (revisão de 19/11/2026). No celular a coluna
          some, e a nota junto. */}
      {/* A nota fixa do push saiu da célula "Nova mensagem": na coluna de 180px
          do celular ela fazia a linha medir 165px contra 69px das outras
          (revisão de 19/11/2026). */}
      <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">
        <p>
          {t("Desligar o push de mensagem desliga todos os avisos deste aparelho fora do app.")}
        </p>
        <p className="max-sm:hidden">{t("E-mail: ainda não disponível.")}</p>
      </div>
    </Card>
  );
}
