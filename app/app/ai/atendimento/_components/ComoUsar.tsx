import { CaretRight, Info } from "@/lib/ui/icons";

type Traduzir = (texto: string) => string;

/**
 * Guia rápido, em linguagem de quem NÃO programa. Fica na própria tela dos
 * roteiros: a função é nova e a explicação precisa estar onde ela é usada.
 *
 * Reescrito no port (PR 3): o guia do autor dizia que o roteiro SÓ começava
 * pelo roteador e que o Fim oferecia "nada, devolver à IA ou skill" — não
 * falava das palavras-gatilho nem de encadear (prova prática do #1130, J1). E
 * frases inteiras, não pedaços: tradução de fragmento sai sem concordância.
 */
export function ComoUsar({ t }: { t: Traduzir }) {
  return (
    <details className="group rounded-xl bg-surface shadow-sm" data-testid="como-usar">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:px-5 lg:text-sm [&::-webkit-details-marker]:hidden">
        <Info size={18} aria-hidden className="shrink-0 text-accent-500" />
        <span className="min-w-0 flex-1">
          {t("Como usar os fluxos de atendimento (guia rápido)")}
        </span>
        <CaretRight
          size={16}
          aria-hidden
          className="shrink-0 text-muted-foreground transition-transform duration-fast group-open:rotate-90"
        />
      </summary>
      <div className="space-y-4 px-4 pb-4 text-sm text-muted-foreground sm:px-5 sm:pb-5">
        <p>
          {t(
            "É um roteiro de perguntas que a IA segue durante a conversa: ela pergunta uma coisa por vez, entende a resposta e guarda o dado no cadastro do cliente.",
          )}
        </p>

        <div>
          <p className="font-semibold text-foreground">{t("Montando o roteiro")}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>{t("Crie o roteiro e dê um nome.")}</li>
            <li>
              {t(
                "No Início, escreva as palavras-gatilho: quando a mensagem do cliente tiver uma delas, o roteiro começa sozinho. Ele também começa por uma intenção em IA › Roteadores, ou quando o card do cliente entra numa etapa do funil que você marcar.",
              )}
            </li>
            <li>
              {t(
                "Adicione uma Pergunta para cada dado, com uma chave curta (ex.: cidade), o tipo e se é obrigatória. O tipo CPF confere o dígito verificador.",
              )}
            </li>
            <li>
              {t(
                "Se quiser, adicione uma Skill — um procedimento da loja que a IA usa naquele passo.",
              )}
            </li>
            <li>
              {t(
                "Ligue as caixas em linha, do Início ao Fim. No Fim, escolha o que acontece ao concluir: nada, orientar a IA, chamar uma skill ou começar outro roteiro.",
              )}
            </li>
            <li>{t("Publique.")}</li>
          </ol>
        </div>

        <div>
          <p className="font-semibold text-foreground">{t("Como a IA se comporta")}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>{t("Só grava uma resposta que esteja escrita na mensagem do cliente.")}</li>
            <li>
              {t(
                "Se o cliente já disser um dado antes de ser perguntado, ela registra sem perguntar.",
              )}
            </li>
            <li>
              {t(
                "Se o cliente corrigir um dado, a resposta é atualizada (quando a pergunta permite correção).",
              )}
            </li>
            <li>
              {t(
                "Pergunta sem resposta é repetida até o máximo de tentativas; depois é encerrada e não trava o roteiro.",
              )}
            </li>
            <li>
              {t(
                "O roteiro para quando uma pessoa assume a conversa, quando o cliente pede para parar, e depois do prazo sem resposta (72 horas, se você não mudar).",
              )}
            </li>
          </ul>
        </div>

        <p>
          {t(
            "As respostas ficam nos campos do cliente e aparecem na ficha dele e na conversa. O que o cliente já respondeu não é perguntado de novo, em nenhum roteiro.",
          )}
        </p>
      </div>
    </details>
  );
}
