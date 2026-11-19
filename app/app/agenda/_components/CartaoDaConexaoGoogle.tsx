"use client";

import { useT } from "@/hooks/i18n/useT";

import { Button } from "@/components/ui/button";
import * as React from "react";
import { useRouter } from "next/navigation";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { GoogleLogo, LinkIcon } from "@/lib/ui/icons";

/**
 * O cartão da agenda conectada — e o caso que importa é o de quem NÃO tem.
 *
 * `GOOGLE_CALENDAR_CLIENT_ID` e `_SECRET` são opcionais (decisão 3.1), então
 * **100% das instalações novas** chegam aqui sem elas. Isso não é borda: é a
 * primeira tela que todo self-hoster vê.
 *
 * Nesse estado o botão NÃO aparece. E não é o mesmo que aparecer desabilitado:
 *
 *   indisponível  (falta o meio, vai ter)      -> existe, disabled, diz o motivo
 *   sem sentido   (não se aplica aqui)         -> não existe
 *   NÃO INSTALADO (a instalação não tem isso)  -> não existe, E a tela explica
 *
 * A terceira é esta, e ela é diferente das outras duas porque quem lê PODE
 * agir — falta uma chave, e há um lugar onde se põe. Botão desabilitado aqui
 * diria "você não pode", quando o certo é "esta instalação ainda não tem".
 */
export function CartaoDaConexaoGoogle({
  configurado,
  contaConectada,
  enderecoDeRetorno,
  linkDeConfiguracao,
}: {
  configurado: boolean;
  /**
   * Para onde mandar quem PODE resolver — a tela do app OAuth no admin da
   * plataforma. Só vem preenchido para quem administra a INSTALAÇÃO: para o
   * resto, nomear a tela seria oferecer uma porta que dá em `notFound()`.
   */
  linkDeConfiguracao?: string;
  /** O que falta, pelo nome. A faixa de uma linha (passo 1.2) não mostra mais o nome da variável; fica no contrato para quem chama. */
  falta: string[];
  contaConectada?: string | null;
  /** O endereço EXATO que o Google exige registrado. Ver o bloco no JSX. */
  enderecoDeRetorno?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [desconectando, setDesconectando] = React.useState(false);

  // NAUTILUS (passo 1.2 do pós-virada): a faixa do Google ocupa uma linha. O
  // que falta na instalação fica atrás de "Ver detalhes": é recado para quem
  // instalou, não para quem abre a Agenda todo dia.
  if (!configurado) {
    // O que falta, dito uma vez e mostrado em dois lugares: na faixa (computador)
    // e no painel que o ponto do cabeçalho abre (celular).
    const detalhes = (
      <div className="space-y-2 text-xs leading-4 text-text-muted">
        {linkDeConfiguracao ? (
          <>
            <p>
              {t(
                "Falta cadastrar o aplicativo do Google desta instalação. Leva um minuto e você faz por aqui mesmo.",
              )}
            </p>
            <a
              href={linkDeConfiguracao}
              data-testid="ir-configurar-google"
              className="hover:text-accent-strong inline-block font-medium text-accent underline underline-offset-2"
            >
              {t("Cadastrar as credenciais do Google")}
            </a>
          </>
        ) : (
          <p>
            {t(
              "Quem instalou o sistema precisa cadastrar o aplicativo do Google. Até lá, a agenda funciona normalmente, só não troca compromissos com o Google.",
            )}
          </p>
        )}
        {enderecoDeRetorno && linkDeConfiguracao ? (
          <p>
            {t("Endereço de retorno para registrar no console do Google:")}{" "}
            <code
              data-testid="endereco-de-retorno"
              className="font-mono text-[11px] break-all text-text select-all"
            >
              {enderecoDeRetorno}
            </code>
          </p>
        ) : null}
      </div>
    );
    return (
      <>
        {/* Celular: a faixa vira um ponto cinza no cabeçalho, como as conexões
            das outras telas. Era a segunda de cinco fileiras de controle antes do
            primeiro horário; o recado (para quem instalou) fica a um toque. */}
        <NoCabecalho>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-testid="google-nao-configurado-no-cabecalho"
                aria-label={t("Agenda do Google indisponível")}
                className="ds-vidro inline-flex size-11 shrink-0 items-center justify-center gap-1 rounded-full text-text-muted [--vidro-sombra:var(--shadow-xs)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:hidden"
              >
                <GoogleLogo size={16} weight="bold" aria-hidden />
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-neutral-400" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] rounded-xl">
              <p className="mb-2 text-sm font-medium text-foreground">
                {t("Agenda do Google indisponível")}
              </p>
              {detalhes}
            </PopoverContent>
          </Popover>
        </NoCabecalho>
        <details
          data-testid="google-nao-configurado"
          className="group rounded-xl bg-surface px-4 py-3 shadow-sm max-md:hidden"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm text-text-muted [&::-webkit-details-marker]:hidden">
            <GoogleLogo size={16} weight="bold" className="shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              <span className="sm:hidden">{t("Agenda do Google indisponível")}</span>
              <span className="hidden sm:inline">
                {t("A agenda do Google ainda não está disponível nesta instalação.")}
              </span>
            </span>
            {/* Sem sublinhado (base E): texto de ação no azul, como os outros. */}
            <span className="shrink-0 text-[13px] font-medium text-accent-700">
              <span className="group-open:hidden sm:hidden">{t("Detalhes")}</span>
              <span className="hidden sm:inline sm:group-open:hidden">{t("Ver detalhes")}</span>
              <span className="hidden group-open:inline">{t("Fechar detalhes")}</span>
            </span>
          </summary>
          <div className="mt-2">{detalhes}</div>
        </details>
      </>
    );
  }

  if (contaConectada) {
    // Base E (Etapa 7): conectada, a conexão vira um SELO na faixa de navegação,
    // como no desenho. A conta, o caminho para configurar e o desconectar moram
    // no painel que o selo abre: continuam a um toque, sem ocupar uma faixa
    // inteira da tela todos os dias.
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="google-conectado"
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-success-bg px-3 text-[13px] font-medium whitespace-nowrap text-success-fg transition-opacity duration-fast ease-out hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:h-9"
          >
            <LinkIcon size={16} weight="bold" aria-hidden />
            <span>{t("Google Agenda conectada")}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] rounded-xl">
          <div className="flex items-start gap-2">
            <GoogleLogo
              size={16}
              weight="bold"
              className="mt-0.5 shrink-0 text-text-muted"
              aria-hidden
            />
            <p className="min-w-0 flex-1 text-sm">
              <span className="block text-[13px] text-text-muted">{t("Agenda conectada:")}</span>
              <span className="block font-medium break-all">{contaConectada}</span>
            </p>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <a
              href="/app/settings/tenant/agenda"
              className="text-[13px] font-medium text-accent underline underline-offset-2"
            >
              {t("Configurar suas agendas")}
            </a>
            <Button
              variant="outline"
              size="sm"
              data-testid="desconectar-google"
              disabled={desconectando}
              onClick={() => {
                setDesconectando(true);
                void fetch("/api/v1/agenda/google/desconectar", { method: "DELETE" })
                  .then(async (r) => {
                    if (!r.ok) throw new Error(await r.text());
                    // `refresh` e não estado local: quem sabe se a conexão saiu é o
                    // servidor. Trocar o cartão no cliente repetiria o "Marcado ✓"
                    // que esta mesma entrega acabou de pagar.
                    router.refresh();
                  })
                  .catch(() => setDesconectando(false));
              }}
            >
              {desconectando ? t("Desconectando…") : t("Desconectar")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-xl bg-surface px-4 py-2 shadow-sm">
      <GoogleLogo size={16} weight="bold" className="shrink-0 text-text-muted" aria-hidden />
      <p className="min-w-0 flex-1 truncate text-sm text-text-muted">
        <span className="sm:hidden">{t("Agenda do Google")}</span>
        <span className="hidden sm:inline">
          {t(
            "Conecte a agenda do Google para ver aqui o que já está marcado lá e mandar para lá o que for marcado aqui.",
          )}
        </span>
      </p>
      <Button
        variant="outline"
        size="sm"
        data-testid="conectar-google"
        className="shrink-0"
        asChild
      >
        <a href="/api/v1/agenda/google/connect">{t("Conectar Google")}</a>
      </Button>
    </div>
  );
}
