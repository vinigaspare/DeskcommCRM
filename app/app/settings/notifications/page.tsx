import { requireAuth } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { Card } from "@/components/ui/card";
import { CaretRight, Warning } from "@/lib/ui/icons";
import { vapidPronto } from "@/lib/notifications/vapid";
import { NotificationPrefsClient } from "./_client";
import { PushProntoNesteEndereco } from "./_push-neste-endereco";
import { TaskReminderPrefs } from "./_tarefas";
import { SonsDosAvisos } from "./_sons";
import { ConteudoNaTelaBloqueada } from "./_tela-bloqueada";

export const dynamic = "force-dynamic";

/**
 * A TELA PRECISA SABER O QUE ESTA INSTALAÇÃO CONSEGUE FAZER.
 *
 * O backend sempre soube: `GET /api/v1/notifications/push` devolve
 * `enabled: false` sem o par VAPID, e o `PUT` recusa com 503 «Web Push não
 * configurado nesta instalação». Quem não perguntava era esta página.
 *
 * O efeito, num primeiro deploy — que é o estado em que NENHUMA instalação tem
 * as chaves —, era o pior tipo de silêncio:
 *
 *  1. a página afirmava «Push (Chrome) já funcionam» de forma incondicional;
 *  2. a pessoa ligava o interruptor de Push e o navegador pedia permissão —
 *     um incômodo real, cobrado do usuário;
 *  3. ela concedia, e `syncPushSubscription()` fazia `return` em silêncio
 *     (`if (!cfg?.data?.enabled || !publicKey) return`);
 *  4. o interruptor ficava ligado, sem nada avisando que a metade que ela
 *     queria — ser avisada com a aba FECHADA — não ia acontecer.
 *
 * E não havia, em lugar nenhum do produto, como descobrir que faltavam duas
 * variáveis no `.env`. Informação que existe no servidor e não chega a quem
 * decide é o mesmo que informação ausente.
 *
 * ⚠️ O INTERRUPTOR CONTINUA LIGÁVEL DE PROPÓSITO, e isto não é descuido: sem
 * VAPID o aviso na bandeja AINDA funciona enquanto a aba está aberta — é
 * `lib/notifications/emit.ts` (pelo service worker ou por `new Notification()`),
 * que não depende de inscrição nenhuma. Desabilitar o controle tiraria capacidade que a
 * instalação tem. O que faltava era dizer a verdade sobre a metade que ela
 * não tem, e como consegui-la.
 *
 * Server component de propósito: `vapidPronto()` é lido no servidor, então a
 * primeira pintura já sai correta — sem fetch, sem estado intermediário em que
 * a tela promete o que não cumpre.
 */
export default async function NotificationsPage() {
  const user = await requireAuth();
  // `t` local em vez do hook: esta página é componente de SERVIDOR, e lá o
  // idioma vem resolvido em `user.idioma` (a cadeia pessoa → organização →
  // padrão vive em `lib/auth/server.ts`), sem reler o `locale` cru.
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);
  const pushPronto = vapidPronto();

  return (
    <div className="flex w-full flex-col gap-4">
      {/* O título visível é da casca (a aba "Notificações"); este fica para leitor de tela. */}
      <h2 className="sr-only">{t("Notificações")}</h2>
      {/* No computador, os avisos à esquerda e os sons numa coluna estreita à
          direita. No celular, tudo numa coluna só. */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* Revisão visual de 18/11/2026: a tela abre no que a pessoa escolhe.
              No computador, o celular bloqueado e a tabela; no celular, os
              interruptores primeiro, como no desenho. */}
          <div className="max-lg:order-2">
            <ConteudoNaTelaBloqueada />
          </div>

          <div className="max-lg:order-1">
            <NotificationPrefsClient />
          </div>

          {/* O card PRÓPRIO dos lembretes de tarefa (#2529), e não mais linhas na
              tabela acima: a tabela decide o que a aba ABERTA faz, e este aviso
              nasce num cron com o site fechado — a escolha mora no servidor, por
              pessoa, e misturar os dois na mesma tabela prometeria o que não
              cumpriria. */}
          <div className="max-lg:order-3">
            <TaskReminderPrefs />
          </div>

          {/* O que esta instalação consegue com o site fechado. Era o primeiro
              bloco da tela, com comandos de terminal; agora fecha a coluna, com
              a frase que importa à vista e o como fazer recolhido. */}
          <div className="max-lg:order-4">
            {pushPronto ? (
              // O par é a metade do servidor; a do navegador (https) só o cliente vê.
              <PushProntoNesteEndereco />
            ) : (
              <Card data-testid="push-status-faltando-chaves" className="p-4 text-sm sm:p-5">
                <p className="flex items-start gap-2 font-medium">
                  <Warning size={18} aria-hidden className="mt-0.5 shrink-0 text-warning" />
                  {t("Nesta instalação, os avisos só aparecem com o site aberto.")}
                </p>
                <details className="group mt-2">
                  <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md font-medium text-accent-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:min-h-0 [&::-webkit-details-marker]:hidden">
                    <CaretRight size={14} aria-hidden className="transition-transform group-open:rotate-90" />
                    {t("Como receber com o site fechado")}
                  </summary>
                  <p className="mt-2 text-muted-foreground">
                    {/* ⚠️ Sem o nome do produto aqui, e não por estilo: a instalação é
                        white-label e `tests/unit/branding.test.ts` varre `app/` atrás de
                        marca escrita à mão. «o site» diz a mesma coisa e serve a quem
                        revende o sistema com a marca dele. */}
                    {t(
                      "Ligar a coluna Celular da tabela já faz o aviso aparecer na bandeja do sistema enquanto você está com o site aberto numa aba. Para receber também com a aba fechada, quem administra o servidor precisa rodar a atualização da instalação: ela cria sozinha, uma única vez, o par de chaves que falta, mesmo quando não há versão nova:",
                    )}
                  </p>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-elevated p-2 text-xs">
                    <code>bash hostgator-setup-kit/update.sh</code>
                  </pre>
                  <p className="mt-2 text-muted-foreground">
                    {t("Em servidor montado sem o kit de instalação, gere o par uma única vez:")}
                  </p>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-elevated p-2 text-xs">
                    <code>npx web-push generate-vapid-keys</code>
                  </pre>
                  <p className="mt-2 text-muted-foreground">
                    {t("O resultado vai no arquivo")} <code>.env</code>, {t("em")}{" "}
                    <code>VAPID_PUBLIC_KEY</code> {t("e")} <code>VAPID_PRIVATE_KEY</code>.{" "}
                    {t("Não troque um par que já existe: trocar desliga os avisos de todo aparelho já inscrito.")}{" "}
                    {t("Email ainda não está disponível.")}
                  </p>
                </details>
              </Card>
            )}
          </div>
        </div>

        <SonsDosAvisos />
      </div>
    </div>
  );
}
