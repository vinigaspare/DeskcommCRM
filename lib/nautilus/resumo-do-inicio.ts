/**
 * NAUTILUS, base E: O RESUMO DO TOPO DO INÍCIO.
 *
 * A frase e as ações de um toque do cartão de resumo. Aqui a frase é montada
 * POR REGRA, a partir dos números que a tela já leu: não chama modelo nenhum.
 * Por isso o cartão se chama "Resumo do dia", e não "Resumo da IA": o que não
 * foi escrito pela IA não leva o nome dela. Se o resumo passar a ser escrito
 * pelo modelo (decisão em aberto, por causa do custo a cada abertura da tela),
 * o texto entra por aqui e o título muda junto.
 *
 * Função pura: recebe os dados e o tradutor, devolve texto. Cada ação leva ao
 * lugar onde a pendência se resolve e traz o número dela no rótulo.
 */
import type { DadosDeHoje, PeriodoDoInicio } from "./inicio";

export interface AcaoSugerida {
  id: "responder" | "confirmar" | "atribuir" | "parados" | "tarefas";
  rotulo: string;
  href: string;
}

export interface ResumoDoInicio {
  frases: string[];
  acoes: AcaoSugerida[];
}

type Tradutor = (texto: string) => string;

const QUANDO: Record<PeriodoDoInicio, string> = { hoje: "hoje", semana: "nesta semana", mes: "neste mês" };
const ANTES: Record<PeriodoDoInicio, string> = { hoje: "ontem a esta hora", semana: "na semana passada", mes: "no mês passado" };

/** Singular ou plural, com o número no lugar de `{n}`. */
function contar(n: number, um: string, varios: string, t: Tradutor): string {
  return t(n === 1 ? um : varios).replace("{n}", String(n));
}

/** Quantas ações o cartão mostra. O desenho tem três. */
export const MAXIMO_DE_ACOES = 3;

export function resumoDoInicio(
  d: Pick<DadosDeHoje, "periodo" | "novos" | "esperando" | "agenda" | "tarefas" | "parados">,
  t: Tradutor,
  variacaoDosNovos: number | null,
): ResumoDoInicio {
  const frases: string[] = [];

  if (!d.novos.falhou) {
    const quando = t(QUANDO[d.periodo]);
    let novos =
      d.novos.atual === 0
        ? t("Nenhum contato novo {quando}").replace("{quando}", quando)
        : contar(d.novos.atual, "{n} contato novo {quando}", "{n} contatos novos {quando}", t).replace("{quando}", quando);
    if (d.novos.atual > 0 && variacaoDosNovos !== null && variacaoDosNovos !== 0) {
      novos += `, ${t(variacaoDosNovos > 0 ? "{pct}% a mais que {antes}" : "{pct}% a menos que {antes}")
        .replace("{pct}", String(Math.abs(variacaoDosNovos)))
        .replace("{antes}", t(ANTES[d.periodo]))}`;
    }
    frases.push(`${novos}.`);
  }

  if (!d.esperando.falhou) {
    if (d.esperando.haMaisDeUmaHora > 0) {
      frases.push(`${contar(d.esperando.haMaisDeUmaHora, "{n} pessoa espera há mais de 1 hora", "{n} pessoas esperam há mais de 1 hora", t)}.`);
    } else if (d.esperando.total > 0) {
      frases.push(`${contar(d.esperando.total, "{n} conversa espera resposta, há menos de 1 hora", "{n} conversas esperam resposta, todas há menos de 1 hora", t)}.`);
    } else {
      frases.push(`${t("Ninguém esperando resposta agora")}.`);
    }
  }

  if (!d.parados.falhou && d.parados.total > 0) {
    frases.push(`${contar(d.parados.total, "{n} negócio está parado", "{n} negócios estão parados", t)}.`);
  }

  // Na ordem do que mais dói: gente esperando, horário sem confirmação, conversa
  // sem dono, negócio parado, tarefa do dia.
  const candidatas: (AcaoSugerida | null)[] = [
    d.esperando.total > 0
      ? { id: "responder", href: "/app/inbox", rotulo: contar(d.esperando.total, "Responder {n} conversa", "Responder as {n} conversas", t) }
      : null,
    d.agenda.aConfirmar > 0
      ? { id: "confirmar", href: "/app/agenda", rotulo: contar(d.agenda.aConfirmar, "Confirmar {n} horário de hoje", "Confirmar os {n} horários de hoje", t) }
      : null,
    d.esperando.semResponsavel > 0
      ? { id: "atribuir", href: "/app/inbox", rotulo: contar(d.esperando.semResponsavel, "Atribuir {n} conversa sem responsável", "Atribuir {n} conversas sem responsável", t) }
      : null,
    d.parados.total > 0
      ? { id: "parados", href: "/app/radar", rotulo: contar(d.parados.total, "Ver {n} negócio parado", "Ver os {n} negócios parados", t) }
      : null,
    d.tarefas.total > 0
      ? { id: "tarefas", href: "/app/tasks", rotulo: contar(d.tarefas.total, "Ver {n} tarefa de hoje", "Ver as {n} tarefas de hoje", t) }
      : null,
  ];

  return { frases, acoes: candidatas.filter((a): a is AcaoSugerida => a !== null).slice(0, MAXIMO_DE_ACOES) };
}
