"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import { useT } from "@/hooks/i18n/useT";

import { differenceInMinutes, format } from "date-fns";
import Link from "next/link";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useHorariosLivres } from "@/hooks/agenda/useHorariosLivres";
import { useRemarcarAgendamento } from "@/hooks/agenda/useRemarcarAgendamento";
import type { MotivoDaGradeTravada } from "@/lib/agenda/grade-interativa";
import { cn } from "@/lib/utils";

import { GradeDaAgenda } from "./GradeDaAgenda";
import type { Agendamento, Pessoa, VisaoDaAgenda } from "./tipos";
import { dataDeParede, diaLocalISO } from "@/lib/agenda/fuso";

/**
 * A AGENDA QUE RESPONDE — o que liga a grade à disponibilidade real e ao
 * caminho de remarcar que já existia.
 *
 * ─── Por que um componente novo, e não mais código em `_client.tsx` ──────
 *
 * Três coisas moram aqui e nenhuma delas é da tela: a consulta de horários
 * livres para a janela que a grade desenha, o estado do gesto de remarcar
 * (proposta → confirmação → otimismo → volta atrás) e a tradução de "a rota
 * respondeu isto" para "a grade está travada por este motivo". `_client.tsx` já
 * tem quase quinhentas linhas e é o arquivo mais disputado desta feature —
 * empilhar mais estado nele é como o painel de marcação acumulou o defeito de
 * ter duas contas para a mesma decisão.
 *
 * ─── A disponibilidade NÃO é recalculada, é perguntada ───────────────────
 *
 * `useHorariosLivres` é o mesmo hook que o painel de marcação usa, batendo na
 * mesma rota que o agente usa. A diferença é só o recorte: o painel pergunta
 * pelo mês que ele está mostrando, a grade pergunta pela janela que ela desenha.
 * Duas perguntas, uma regra — então tela e agente nunca discordam sobre o que
 * está livre. Reimplementar jornada aqui seria mais rápido e criaria exatamente
 * essa discordância, que aparece como 422 na cara de quem clicou.
 */
export function AgendaInterativa({
  visao,
  ancora,
  agora,
  fuso,
  pessoas,
  agendamentos,
  recorte,
  tipos,
  tipo,
  onEscolherTipo,
  onMarcarEm,
  onEncaixarEm,
  onAbrirAgendamento,
  className,
  classeDaGrade,
}: {
  visao: VisaoDaAgenda;
  ancora: Date;
  /** INJETADO, como na grade: relógio lido aqui dentro daria dois relógios ao teste. */
  agora: Date;
  /**
   * O fuso RESOLVIDO da organização — a régua de hora de parede da grade.
   * Sem ele a grade desenha no relógio do navegador (issue #1362).
   */
  fuso: string;
  pessoas: Pessoa[];
  agendamentos: Agendamento[];
  /** A MESMA janela que a grade desenha — vem de quem já a calcula, sem recontá-la. */
  recorte: { de: string; ate: string };
  /**
   * O tipo de agendamento escolhido. `null` = a organização não cadastrou
   * nenhum, e aí não há o que marcar: a grade volta a ser só leitura e quem
   * explica é o cabeçalho da tela, que já diz "cadastre um tipo para começar".
   * Inventar aqui uma quarta razão de bloqueio repetiria a mensagem no lugar
   * errado.
   */
  tipo: { id: string; duracaoMin: number } | null;
  /**
   * OS TIPOS, para o seletor que esta tela não tinha — e a ausência dele virou
   * defeito no primeiro contato com dado real.
   *
   * A grade oferece a disponibilidade de UM tipo (é o que a rota pede), e até
   * aqui esse tipo era `tiposIniciais[0]`: o primeiro em ordem alfabética,
   * escolhido por ninguém e invisível na tela. Numa organização com
   * "Atendimento", "Consulta" e "Reunião", a grade inteira desenhava a
   * disponibilidade de "Atendimento" — e, se o dono dele não tivesse jornada
   * publicada, a grade travava com "não consegui carregar os horários" enquanto
   * os outros dois tipos tinham vaga. Medido na primeira execução da spec
   * nova, contra o banco do e2e.
   *
   * O seletor existia, mas DENTRO do painel de marcação: escolher o tipo era
   * parte de marcar. Agora ele também governa o que a grade mostra, e
   * configuração que governa a tela precisa de superfície NA tela — é o
   * invariante 6 do Sistema Vivo. O estado é o mesmo nos dois lugares: trocar
   * aqui troca lá.
   */
  tipos: Array<{ id: string; nome: string; duracaoMin: number }>;
  onEscolherTipo: (id: string) => void;
  /**
   * O clique num bloco livre da grade. OPCIONAL de propósito: quem só lê não
   * recebe esta prop, e a AUSÊNCIA dela é o que desmonta a interação inteira
   * abaixo — oferecer o gesto a quem não pode executá-lo é oferecer um 403, que
   * é o defeito que este PR fecha. `undefined` = grade de leitura.
   */
  onMarcarEm?: (instante: string) => void;
  /** Nautilus: o encaixe por toque em bloco vazio — ver `InteracaoDaGrade.onEncaixarEm`. */
  onEncaixarEm?: (instante: string) => void;
  onAbrirAgendamento?: (id: string) => void;
  className?: string;
  /**
   * A altura da GRADE, e não do conjunto: o seletor de tipo e o aviso ficam
   * abaixo dela e não podem roubar a altura que a grade tem para mostrar o dia.
   */
  classeDaGrade?: string;
}) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data: horarios, isError: horariosFalharam } = useHorariosLivres(
    tipo ? { event_type_id: tipo.id, de: recorte.de, ate: recorte.ate } : null,
  );

  const horariosPorDia = React.useMemo(() => {
    const mapa: Record<string, Array<{ instante: string; rotulo: string }>> = {};
    for (const s of horarios?.slots ?? []) {
      const d = new Date(s.inicio);
      // Chave E rótulo no fuso da ORGANIZAÇÃO: a grade da ao lado já desenha
      // nessa régua, e um `format(d, ...)` aqui anuncia "às 09:00" para um
      // bloco que pinta às 10:00 (issue #1362).
      (mapa[diaLocalISO(d, fuso)] ??= []).push({
        instante: s.inicio,
        rotulo: format(dataDeParede(d, fuso), "HH:mm"),
      });
    }
    return mapa;
  }, [horarios, fuso]);

  /**
   * Por que a grade está travada — a MESMA ordem do painel de marcação, e de
   * propósito: as duas telas do mesmo produto respondendo diferente à mesma
   * pergunta é o que faz alguém abrir chamado dizendo que a agenda "às vezes
   * some".
   *
   * `?? true` no `publicou_horarios` seria o defeito que o painel já pagou —
   * com a resposta ausente (erro), o `?? true` diz "publicou" e a tela trava sem
   * aviso nenhum. Por isso o erro é testado ANTES, e a ausência de resposta não
   * vira afirmação.
   */
  const semResponsavel = horarios?.falta_configurar === "responsavel";
  const motivo: MotivoDaGradeTravada | null = horariosFalharam
    ? "erro"
    : horarios && !horarios.publicou_horarios
      ? "sem-jornada"
      : horarios && horarios.slots.length === 0
        ? "sem-vaga"
        : null;

  // ─── REMARCAR: proposta → confirmação → otimismo → volta atrás ─────────
  const remarcar = useRemarcarAgendamento();
  const [pendente, setPendente] = React.useState<{ id: string; instante: string } | null>(null);
  const [recusa, setRecusa] = React.useState<string | null>(null);
  /**
   * O card na posição NOVA antes de o servidor confirmar.
   *
   * É o que faz o gesto parecer imediato — e é por isso que ele tem de saber
   * voltar. Card que fica no lugar novo depois de o servidor recusar mente
   * sobre o estado real, e a mentira é pior que a lentidão: a pessoa fecha a
   * tela achando que remarcou.
   */
  const [otimista, setOtimista] = React.useState<{
    id: string;
    comeca: string;
    termina: string;
    /** Para onde ele volta, se voltar. */
    antes: { comeca: string; termina: string };
  } | null>(null);

  /**
   * O otimismo termina quando o dado REAL o alcança — não no `onSuccess`.
   *
   * Limpar na resposta do PATCH devolveria o card ao horário antigo por um
   * quadro, até o `useAgendamentos` refazer a busca que a invalidação disparou.
   * Um piscar para trás depois de "remarcado" é indistinguível de falha.
   */
  React.useEffect(() => {
    if (!otimista) return;
    const real = agendamentos.find((a) => a.id === otimista.id);
    if (real && new Date(real.comeca).getTime() === new Date(otimista.comeca).getTime()) {
      setOtimista(null);
    }
  }, [agendamentos, otimista]);

  const desenhados = React.useMemo(
    () =>
      otimista
        ? agendamentos.map((a) =>
            a.id === otimista.id ? { ...a, comeca: otimista.comeca, termina: otimista.termina } : a,
          )
        : agendamentos,
    [agendamentos, otimista],
  );

  const confirmar = React.useCallback(() => {
    if (!pendente) return;
    const alvo = agendamentos.find((a) => a.id === pendente.id);
    if (!alvo) return;
    const duracao = Math.max(differenceInMinutes(new Date(alvo.termina), new Date(alvo.comeca)), 15);
    const comeca = new Date(pendente.instante);
    const antes = { comeca: alvo.comeca, termina: alvo.termina };
    setOtimista({
      id: alvo.id,
      comeca: comeca.toISOString(),
      termina: new Date(comeca.getTime() + duracao * 60_000).toISOString(),
      antes,
    });
    setPendente(null);
    void remarcar.mutateAsync({ id: alvo.id, starts_at: pendente.instante }).catch(() => {
      // O toast do `showApiError` já diz o que o servidor respondeu; o que ele
      // NÃO diz é que o card voltou. Sem esta linha o aviso some junto com o
      // toast e a tela fica sem registro de que a remarcação não valeu.
      setOtimista(null);
      setRecusa(
        t("A remarcação não foi aceita — o compromisso voltou para {data}.").replace(
          "{data}",
          format(dataDeParede(new Date(antes.comeca), fuso), t("EEEE, d 'de' MMMM 'às' HH:mm"), {
            locale: localeDaData,
          }),
        ),
      );
    });
  }, [agendamentos, pendente, remarcar, localeDaData, t, fuso]);

  const nomeDoPendente = pendente
    ? (agendamentos.find((a) => a.id === pendente.id)?.titulo ?? t("o compromisso"))
    : "";

  return (
    <div className={cn("flex min-h-0 flex-col gap-3", className)}>
      {horarios?.google_cobertura_parcial && <p role="status" className="text-[13px] text-warning-fg">{t("Ocupação do Google ainda não verificada neste período.")}</p>}
      {/* A CONFIRMAÇÃO, antes de consumar. Remarcar avisa o cliente do outro
          lado — a regra do tempo da doutrina do Sistema Vivo pede que a ação
          que sai para fora aconteça no tempo do humano, não no do gesto. */}
      {pendente && (
        <div
          data-testid="confirmar-remarcacao"
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft px-4 py-3"
        >
          <p className="text-[13px] leading-snug text-text">
            {t("Remarcar")} <span className="font-semibold">{nomeDoPendente}</span> {t("para")}{" "}
            <span className="font-semibold">
              {format(dataDeParede(new Date(pendente.instante), fuso), t("EEEE, d 'de' MMMM 'às' HH:mm"), {
                locale: localeDaData,
              })}
            </span>
            {t("? Quem foi atendido recebe o aviso da mudança.")}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPendente(null)}>
              {t("Cancelar")}
            </Button>
            <Button size="sm" data-testid="confirmar-remarcacao-botao" onClick={confirmar}>
              {t("Remarcar")}
            </Button>
          </div>
        </div>
      )}

      {recusa && (
        <div
          data-testid="remarcacao-recusada"
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl bg-warning-bg px-4 py-3"
        >
          <p className="text-[13px] leading-snug text-text">{recusa}</p>
          <button
            type="button"
            onClick={() => setRecusa(null)}
            className="shrink-0 rounded-full px-2 py-1 text-[13px] font-medium text-text-muted underline underline-offset-2 hover:text-text"
          >
            {t("Entendi")}
          </button>
        </div>
      )}

      <GradeDaAgenda
        visao={visao}
        ancora={ancora}
        agora={agora}
        fuso={fuso}
        pessoas={pessoas}
        agendamentos={desenhados}
        onAbrirAgendamento={onAbrirAgendamento}
        className={cn("min-h-0 flex-1", classeDaGrade)}
        interacao={
          tipo && onMarcarEm
            ? {
                horariosPorDia,
                motivo,
                duracaoMin: tipo.duracaoMin,
                onMarcarEm,
                onEncaixarEm,
                onArrastarPara: ({ instante, razao, id }) => {
                  if (!instante) {
                    // RECUSA EXPLÍCITA, sem tocar no servidor: o destino não
                    // está na disponibilidade publicada. Remarcar assim mesmo
                    // criaria um compromisso que o motor não teria oferecido.
                    setPendente(null);
                    setRecusa(t("Não dá para remarcar para esse horário — {motivo}.").replace("{motivo}", t(razao)));
                    return;
                  }
                  setRecusa(null);
                  setPendente({ id, instante });
                },
              }
            : undefined
        }
      />

      {/*
        O TIPO E O MOTIVO DESCERAM PARA BAIXO DA GRADE (base E). No desenho a
        grade começa logo abaixo da faixa de navegação e mostra o dia de
        trabalho inteiro na primeira tela; o seletor de tipo e o aviso de
        configuração, acima dela, empurravam a grade para baixo da dobra. Os dois
        continuam aqui, na mesma tela e com os mesmos efeitos, e o motivo
        continua escrito também em cada bloco (`title` e `aria-label`).
      */}
      {tipos.length > 1 && (
        <div
          data-testid="tipo-da-grade"
          className="flex min-w-0 items-center gap-2 text-[13px] text-text-muted"
        >
          <span className="shrink-0">{t("Horários livres de")}</span>
          {/* Controle segmentado da fundação: o trilho rola para o lado quando
              os tipos não cabem, na mesma linha do rótulo, em vez de quebrar. */}
          <div className={cn(trilhoSegmentado, "min-w-0")}>
            {tipos.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`tipo-da-grade-${t.id}`}
                aria-pressed={t.id === tipo?.id}
                onClick={() => onEscolherTipo(t.id)}
                className={opcaoSegmentada(t.id === tipo?.id)}
              >
                {t.nome}
              </button>
            ))}
          </div>
        </div>
      )}

      {/*
        O MOTIVO EM TEXTO, e não só no `title` de cada bloco.

        Atributo de hover não existe para quem usa toque — que é o dono de
        clínica com o celular na mão e o paciente na frente. É a mesma razão
        pela qual `PainelDeMarcacao` mostra o bloco de motivo acima do
        calendário em vez de confiar no `title` dos dias.
      */}
      {motivo && (
        <div
          data-testid="motivo-da-grade"
          data-motivo={motivo}
          role="status"
          className="rounded-xl bg-surface px-4 py-3 text-[13px] leading-snug text-text-muted shadow-sm"
        >
          {motivo === "sem-jornada" ? (
            // FALTA CONFIGURAR, NÃO FALHA (passo 1.2 do pós-virada): o aviso
            // vira porta para a tela que resolve. Sem "Você": esta grade é a de
            // quem a agenda mostra, que pode não ser quem está logado.
            <div data-testid="configurar-agenda" className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-text">
                  {semResponsavel
                    ? t("Este tipo de agendamento ainda não tem responsável.")
                    : t("Os horários de atendimento ainda não foram configurados.")}
                </p>
                <p>
                  {semResponsavel
                    ? t("Escolha quem atende este tipo para os horários aparecerem na grade.")
                    : t("Configure os dias e horários de quem atende para marcar pela grade. O agente também usa esses horários.")}
                </p>
              </div>
              <Button asChild size="sm" variant="outline" className="shrink-0">
                <Link
                  href={semResponsavel ? "/app/settings/tenant/agenda" : "/app/team?aba=atendimento"}
                  data-testid="ir-configurar-horarios"
                >
                  {semResponsavel ? t("Escolher responsável") : t("Configurar horários")}
                </Link>
              </Button>
            </div>
          ) : motivo === "erro" ? (
            <>
              <span className="font-semibold text-text">{t("Não consegui carregar os horários.")}</span> {t("Os blocos ficam bloqueados até eu conseguir, porque é mais seguro que oferecer um horário que talvez não exista.")}
            </>
          ) : (
            <>
              <span className="font-semibold text-text">{t("Nenhum horário livre neste período.")}</span>{" "}
              {onEncaixarEm
                ? t("Toque num horário vazio para encaixar alguém.")
                : t("Os blocos vazios continuam aqui, e o que estiver publicado fica clicável.")}
            </>
          )}
        </div>
      )}
    </div>
  );
}
