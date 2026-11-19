"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { copyToClipboard } from "@/lib/clipboard";
import { ensureNotifyServiceWorker } from "@/lib/notifications/service_worker";
import { estadoDoApp, type AmbienteDoAparelho } from "@/lib/pwa/estado-da-instalacao";
import { pedirInstalacao, usePedidoDeInstalacao } from "@/lib/pwa/pedido-de-instalacao";
import { Check, Copy } from "@/lib/ui/icons";

type Aparelho = Omit<AmbienteDoAparelho, "temPedido">;

interface NavegadorComExtras {
  readonly standalone?: boolean;
  readonly userAgentData?: { readonly mobile?: boolean };
}

/** Lido depois de montar: o servidor não conhece aparelho, navegador nem endereço. */
async function lerAparelho(): Promise<Aparelho> {
  const seguro = window.isSecureContext;
  // Registrar é também a prova: https com certificado não reconhecido recusa.
  const registro = seguro ? await ensureNotifyServiceWorker() : null;
  const extras = navigator as Navigator & NavegadorComExtras;
  return {
    seguro,
    swOk: registro !== null,
    standalone:
      window.matchMedia("(display-mode: standalone)").matches || extras.standalone === true,
    ua: navigator.userAgent,
    plataforma: navigator.platform,
    toques: navigator.maxTouchPoints,
    celularPelaDica: extras.userAgentData?.mobile === true,
    dedo: window.matchMedia("(pointer: coarse)").matches,
  };
}

/** O cartão de cada situação. `titulo` só entra onde há o que instalar. */
function Caixa({
  estado,
  titulo,
  children,
}: {
  estado: string;
  /** Já traduzido. */
  titulo?: string;
  children: ReactNode;
}) {
  return (
    <Card
      data-testid={`app-${estado}`}
      className="flex flex-col gap-3 p-4 text-[15px] leading-snug sm:p-5 lg:text-sm"
    >
      {titulo ? <h3 className="ds-titulo-de-cartao">{titulo}</h3> : null}
      {children}
    </Card>
  );
}

/** A frase que abre o cartão quando não há passo a passo: diz a situação. */
const SITUACAO = "ds-titulo-de-cartao";
/** O texto cinza de apoio, embaixo dos passos ou da situação. */
const APOIO = "text-sm text-muted-foreground";

/** Os passos numerados do desenho: a bolinha azul com o número e o texto ao lado. */
function Passos({ children }: { children: ReactNode }) {
  return <ol className="flex flex-col gap-3 [counter-reset:passo]">{children}</ol>;
}
function Passo({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 [counter-increment:passo] before:grid before:size-7 before:shrink-0 before:place-items-center before:rounded-full before:bg-accent before:text-[13px] before:font-semibold before:text-accent-foreground before:tabular-nums before:content-[counter(passo)]">
      <span className="min-w-0 pt-0.5">{children}</span>
    </li>
  );
}

/**
 * O endereço que o passo 1 manda abrir no celular, com o botão de copiar.
 *
 * O passo dizia "Abra este endereço" sem mostrar endereço nenhum (revisão de
 * 19/11/2026). Só renderiza depois de montar (o pai mostra o esqueleto antes),
 * então `window.location` existe.
 */
function EnderecoDoApp() {
  const t = useT();
  const [copiado, setCopiado] = useState(false);
  const endereco = window.location.origin;
  return (
    <span className="mt-2 flex flex-wrap items-center gap-2">
      <code
        className="min-w-0 rounded-md bg-surface-elevated px-3 py-1.5 font-mono text-sm break-all"
        data-endereco-do-app=""
      >
        {endereco}
      </code>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={t("Copiar endereço")}
        onClick={() =>
          void copyToClipboard(endereco).then((ok) => {
            if (ok) setCopiado(true);
          })
        }
      >
        {copiado ? <Check aria-hidden /> : <Copy aria-hidden />}
        {copiado ? t("Copiado") : t("Copiar")}
      </Button>
    </span>
  );
}

/**
 * Enquanto o aparelho não foi lido. Tem a altura do cartão mais comum (título e
 * três passos), para a tela não pular quando o passo a passo chega.
 */
function EsqueletoDoApp() {
  return (
    <Card aria-busy data-testid="app-carregando" className="flex flex-col gap-3 p-4 sm:p-5">
      <span className="ds-esqueleto block h-6 w-40 rounded-full" />
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex items-center gap-3">
          <span className="ds-esqueleto size-7 shrink-0 rounded-full" />
          <span className="ds-esqueleto block h-4 flex-1 rounded-full" />
        </span>
      ))}
    </Card>
  );
}

export function AplicativoNoCelular() {
  const t = useT();
  const temPedido = usePedidoDeInstalacao();
  const [aparelho, setAparelho] = useState<Aparelho | null>(null);

  useEffect(() => {
    let vivo = true;
    void lerAparelho().then((lido) => {
      if (vivo) setAparelho(lido);
    });
    return () => {
      vivo = false;
    };
  }, []);

  if (!aparelho) return <EsqueletoDoApp />;
  const estado = estadoDoApp({ ...aparelho, temPedido });
  const avisos = (
    <Link
      href="/app/settings/notifications"
      className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline"
    >
      {t("Ligar os avisos em Notificações")}
    </Link>
  );

  switch (estado) {
    case "sem-https":
      return (
        <Caixa estado={estado}>
          <p className={SITUACAO}>{t("Esta instalação não tem app no celular.")}</p>
          <p className={APOIO}>
            {t(
              "O endereço não usa conexão segura (https), e sem ela nenhum navegador instala o app nem entrega aviso com o app fechado. Quem administra o servidor pode ligar um domínio com https.",
            )}
          </p>
        </Caixa>
      );
    case "sem-sw":
      return (
        <Caixa estado={estado}>
          <p className={SITUACAO}>
            {t("Este navegador não conseguiu preparar o app neste endereço.")}
          </p>
          <p className={APOIO}>
            {t("Se o sistema acabou de ser atualizado, espere um pouco e recarregue a página.")}
          </p>
          <p className={APOIO}>
            {t(
              "Isso acontece no modo privado e quando o certificado de segurança do endereço não é reconhecido. Abra o endereço no Chrome ou no Safari, fora do modo privado; se continuar, quem administra o servidor precisa de um certificado válido.",
            )}
          </p>
        </Caixa>
      );
    case "instalado":
      return (
        <Caixa estado={estado}>
          <p className={SITUACAO}>{t("Você já está usando o app.")}</p>
          {avisos}
        </Caixa>
      );
    case "iphone-embutido":
    case "android-embutido":
      return (
        <Caixa estado={estado}>
          <p className={SITUACAO}>
            {t("Este navegador, aberto de dentro de outro aplicativo, não instala o app.")}
          </p>
          <p className={APOIO}>
            {estado === "iphone-embutido"
              ? t("Toque no menu (⋯) e escolha Abrir no Safari. Depois, volte a esta tela.")
              : t("Toque no menu (⋮) e escolha Abrir no Chrome. Depois, volte a esta tela.")}
          </p>
        </Caixa>
      );
    case "iphone":
    case "iphone-outro-navegador":
      return (
        <Caixa estado={estado} titulo={t("Instalar o app")}>
          <Passos>
            <Passo>
              {estado === "iphone"
                ? t("Toque em Compartilhar, na barra do Safari.")
                : t("Toque em Compartilhar, no menu ou na barra de endereço do navegador.")}
            </Passo>
            <Passo>{t("Escolha Adicionar à Tela de Início.")}</Passo>
            <Passo>
              {t(
                "Abra pelo ícone novo, entre de novo com seu e-mail e senha e ligue os avisos em Notificações.",
              )}
            </Passo>
          </Passos>
          <p className={APOIO}>
            {t(
              "No iPhone, os avisos só funcionam no app aberto pela tela de início, com iOS 16.4 ou mais novo.",
            )}
          </p>
          {estado === "iphone" && (
            <p className={APOIO}>
              {t(
                "Não achou a opção? Se o link foi aberto por outro aplicativo (como o WhatsApp), toque em Abrir no Safari e repita.",
              )}
            </p>
          )}
        </Caixa>
      );
    case "android-botao":
      return (
        <Caixa estado={estado} titulo={t("Instalar o app")}>
          <p>{t("Instale o app para abrir pelo ícone e receber os avisos.")}</p>
          <Button size="lg" className="self-start" onClick={() => void pedirInstalacao()}>
            {t("Instalar app")}
          </Button>
          {avisos}
        </Caixa>
      );
    case "android-menu":
      return (
        <Caixa estado={estado} titulo={t("Instalar o app")}>
          <p>{t("No menu do navegador (⋮), toque em Instalar app ou Adicionar à tela inicial.")}</p>
          <p className={APOIO}>
            {t("Depois, abra pelo ícone novo e ligue os avisos em Notificações.")}
          </p>
          <p className={APOIO}>
            {t(
              "Não achou a opção? Se o link foi aberto por outro aplicativo (como o WhatsApp), toque no menu (⋮), escolha Abrir no Chrome e repita.",
            )}
          </p>
        </Caixa>
      );
    case "outro":
      return (
        // No computador, os três passos do desenho (revisão visual de
        // 18/11/2026); antes era uma frase só, num cartão estreito.
        <Caixa estado={estado} titulo={t("Instalar o app")}>
          <Passos>
            <Passo>
              {t("Abra este endereço no navegador do celular.")}
              <EnderecoDoApp />
            </Passo>
            <Passo>
              {t(
                "Toque em Compartilhar ou no menu do navegador e escolha Adicionar à Tela de Início.",
              )}
            </Passo>
            <Passo>
              {t(
                "Abra pelo ícone novo, entre de novo com seu e-mail e senha e ligue os avisos em Notificações.",
              )}
            </Passo>
          </Passos>
          <p className={APOIO}>
            {t("No computador, Chrome e Edge instalam pelo ícone na barra de endereço.")}
          </p>
        </Caixa>
      );
  }
}
