/**
 * Horário de funcionamento do agente — a regra que a tela oferecia e ninguém lia.
 *
 * ## O defeito que este arquivo existe para consertar
 *
 * `TriggerEditor.tsx` mostra "Só atender em horário de funcionamento" com fuso,
 * início, fim e dias da semana, e grava tudo em
 * `ai_agent_versions.trigger_config.filters.business_hours`. O ÚNICO leitor
 * desse campo era `lib/ai/dispatcher/triggers.ts` — o dispatcher legado, que
 * hoje é NO-OP permanente (`app/api/v1/cron/agent-dispatcher/route.ts`). O
 * runtime vivo (`lib/agent-engine`) nunca soube que o campo existia.
 *
 * Resultado medido numa instalação real (2026-08-18): a versão publicada dizia
 * 08:00–18:00, seg–sex, e o agente respondia 21:55 de uma terça — porque nada
 * consultava a janela. Um controle que a tela oferece e o código ignora mente
 * para quem configurou; é o mesmo defeito que o `HANDOFF-followup-vivo.md`
 * cataloga como "o tempo adaptativo é decorativo".
 *
 * ## Por que ADIAR, e não descartar
 *
 * O dispatcher morto tratava "fora da janela" como `no_match`: a mensagem
 * simplesmente não era respondida, nunca. Aqui o turno é REAGENDADO para a
 * abertura da janela — quem escreveu às 22h é atendido às 8h, e não no
 * esquecimento. Silêncio permanente é o modo de falha que este repo já pagou
 * caro; a janela pode atrasar a resposta, não pode sumir com ela.
 *
 * ## Falha ABERTA, sempre
 *
 * `trigger_config` é jsonb livre: fuso inválido, horário torto, dias vazios,
 * shape estranho — tudo devolve `null` (sem janela), e sem janela o agente
 * responde. A direção segura aqui é o contrário da doutrina de tools: uma
 * config quebrada não pode virar mordaça.
 */

export interface JanelaDeAtendimento {
  /** IANA (`America/Sao_Paulo`). Inválido ⇒ a janela inteira é descartada. */
  timezone: string;
  /** `HH:MM` local. */
  start: string;
  /** `HH:MM` local, sempre MAIOR que `start` (ver `lerJanelaDeAtendimento`). */
  end: string;
  /** 0=domingo … 6=sábado, sem repetição, ao menos um. */
  weekdays: number[];
  /**
   * O que o intervalo acima QUER DIZER (pedido da editora, 27/11/2026).
   *
   * `dentro` (o padrão, e o único que existia): o agente atende DENTRO do
   * intervalo e adia o que chega fora dele.
   *
   * `fora`: o intervalo é o horário da EQUIPE. O agente atende quando a equipe
   * não está — à noite, no fim de semana e nos feriados — e a mensagem que
   * chega no horário da equipe vai para a equipe, sem resposta da IA
   * (`inbound-turn.ts`). Não é "dentro" ao contrário com outro nome: fora do
   * horário dele o agente NÃO adia nada, porque adiar para o horário da equipe
   * seria entregar a ela uma conversa que a IA começaria a responder às 8h.
   */
  modo: ModoDaJanela;
  /**
   * Dias em que o intervalo NÃO abre, mesmo sendo dia da semana marcado:
   * `MM-DD` vale todo ano, `YYYY-MM-DD` vale só naquele dia. Lista explícita,
   * e não a de `lib/lgpd/holidays-br.ts`, de propósito: aquela traz Carnaval e
   * Corpo de Deus, que muita empresa trabalha — quem configura decide.
   */
  feriados: string[];
}

export const MODOS_DA_JANELA = ['dentro', 'fora'] as const;
export type ModoDaJanela = (typeof MODOS_DA_JANELA)[number];

/** `MM-DD` (todo ano) ou `YYYY-MM-DD` (um dia só). */
export const FERIADO_RX = /^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

/** Teto da lista — também o da validação (`lib/ai/agents/validation.ts`). */
export const MAXIMO_DE_FERIADOS = 60;

const HORA_RX = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

function minutosDe(hhmm: string): number | null {
  const m = HORA_RX.exec(hhmm);
  if (m === null) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Extrai a janela de `trigger_config` (jsonb livre da versão publicada).
 * `null` = sem janela declarada OU declarada de forma que não dá para obedecer.
 */
export function lerJanelaDeAtendimento(triggerConfig: unknown): JanelaDeAtendimento | null {
  if (typeof triggerConfig !== 'object' || triggerConfig === null) return null;
  const filters = (triggerConfig as { filters?: unknown }).filters;
  if (typeof filters !== 'object' || filters === null) return null;
  const bh = (filters as { business_hours?: unknown }).business_hours;
  if (typeof bh !== 'object' || bh === null) return null;

  const { timezone, start, end, weekdays } = bh as {
    timezone?: unknown;
    start?: unknown;
    end?: unknown;
    weekdays?: unknown;
  };
  if (typeof timezone !== 'string' || timezone.trim() === '') return null;
  if (typeof start !== 'string' || typeof end !== 'string') return null;

  const inicio = minutosDe(start);
  const fim = minutosDe(end);
  if (inicio === null || fim === null) return null;
  // Janela que vira a meia-noite (22:00–02:00) não é suportada, e recusá-la é
  // melhor que interpretá-la ao contrário: `fim <= inicio` viraria "fechado
  // sempre", que é justamente a mordaça que este arquivo não pode criar.
  if (fim <= inicio) return null;

  if (!Array.isArray(weekdays) || weekdays.length === 0) return null;
  const dias = [
    ...new Set(
      weekdays.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6),
    ),
  ];
  if (dias.length === 0) return null;

  // Fuso que o ambiente não conhece ⇒ sem janela (falha aberta).
  try {
    relogioLocal(timezone, new Date());
  } catch {
    return null;
  }

  const { modo, feriados } = bh as { modo?: unknown; feriados?: unknown };
  // Modo desconhecido cai no `dentro`, o comportamento de sempre: ler "fora"
  // onde ninguém escreveu calaria o agente no horário em que ele atendia.
  const modoLido: ModoDaJanela = modo === 'fora' ? 'fora' : 'dentro';
  const feriadosLidos = Array.isArray(feriados)
    ? [...new Set(feriados.filter((f): f is string => typeof f === 'string' && FERIADO_RX.test(f)))].slice(
        0,
        MAXIMO_DE_FERIADOS,
      )
    : [];

  return { timezone, start, end, weekdays: dias, modo: modoLido, feriados: feriadosLidos };
}

/** `YYYY-MM-DD` do dia local, no fuso da janela. */
function dataLocal(timezone: string, agora: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora);
  const valor = (tipo: Intl.DateTimeFormatPartTypes): string =>
    partes.find((p) => p.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

/** Soma dias de CALENDÁRIO a um `YYYY-MM-DD` (aritmética em UTC, sem fuso). */
function somarDias(ymd: string, dias: number): string {
  const [a, m, d] = ymd.split('-').map(Number);
  const data = new Date(Date.UTC(a ?? 1970, (m ?? 1) - 1, d ?? 1));
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

/** O dia `YYYY-MM-DD` está na lista de feriados (anual `MM-DD` ou data cheia)? */
export function ehFeriadoDaJanela(janela: Pick<JanelaDeAtendimento, 'feriados'>, ymd: string): boolean {
  // `?? []`: janela montada à mão (dublê, chamador antigo) sem a lista não pode
  // virar exceção no meio do turno — sem lista, nenhum dia é feriado.
  const feriados = (janela.feriados as string[] | undefined) ?? [];
  return feriados.includes(ymd) || feriados.includes(ymd.slice(5));
}

/**
 * O INTERVALO configurado está aberto agora? Dia da semana marcado, que não é
 * feriado, e o relógio entre `start` (inclusive) e `end` (exclusive).
 *
 * Não diz se o AGENTE atende: no modo `fora` é justamente o contrário
 * (`agenteAtendeAgora`). Erro de relógio ⇒ `false` (intervalo fechado), que no
 * modo `fora` deixa o agente atender — a mesma falha aberta do arquivo.
 */
export function intervaloAberto(janela: JanelaDeAtendimento, agora: Date): boolean {
  let local: { dia: number; minutos: number };
  let hoje: string;
  try {
    local = relogioLocal(janela.timezone, agora);
    hoje = dataLocal(janela.timezone, agora);
  } catch {
    return false;
  }
  const inicio = minutosDe(janela.start);
  const fim = minutosDe(janela.end);
  if (inicio === null || fim === null) return false;
  return (
    janela.weekdays.includes(local.dia) &&
    !ehFeriadoDaJanela(janela, hoje) &&
    local.minutos >= inicio &&
    local.minutos < fim
  );
}

/**
 * O agente atende agora? `dentro`: o intervalo está aberto. `fora`: o
 * intervalo (o da equipe) está fechado. Sem janela, sempre atende.
 */
export function agenteAtendeAgora(janela: JanelaDeAtendimento | null, agora: Date): boolean {
  if (janela === null) return true;
  const aberto = intervaloAberto(janela, agora);
  return janela.modo === 'fora' ? !aberto : aberto;
}

/** Dia da semana (0–6) e minutos desde a meia-noite NO FUSO da janela. */
function relogioLocal(timezone: string, agora: Date): { dia: number; minutos: number } {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(agora);

  const valor = (tipo: Intl.DateTimeFormatPartTypes): string =>
    partes.find((p) => p.type === tipo)?.value ?? '';

  const DIAS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dia = DIAS[valor('weekday')] ?? 0;
  // 24 é a meia-noite em algumas ICUs com hour12:false — normaliza para 0.
  const hora = Number(valor('hour')) % 24;
  return { dia, minutos: hora * 60 + Number(valor('minute')) };
}

/**
 * `null` = a janela está ABERTA agora (o turno segue). Caso contrário, quantos
 * milissegundos faltam para a próxima abertura — sempre > 0.
 *
 * ponytail: a conta é feita em minutos de relógio de parede, então uma virada de
 * horário de verão dentro do intervalo desloca o alvo em até 1h (o job acorda,
 * reavalia e reagenda — a janela nunca é pulada, só reconferida). Brasil não tem
 * DST hoje; se algum fuso de cliente tiver e a hora importar, o upgrade é somar
 * o offset do dia-alvo, não uma biblioteca inteira.
 */
export function msAteAJanelaAbrir(janela: JanelaDeAtendimento, agora: Date): number | null {
  let local: { dia: number; minutos: number };
  try {
    local = relogioLocal(janela.timezone, agora);
  } catch {
    return null; // falha aberta
  }

  const inicio = minutosDe(janela.start);
  const fim = minutosDe(janela.end);
  if (inicio === null || fim === null) return null;

  if (intervaloAberto(janela, agora)) return null;

  let hoje: string;
  try {
    hoje = dataLocal(janela.timezone, agora);
  } catch {
    return null; // falha aberta
  }

  // Até 40 dias à frente: a lista de feriados pode fechar semanas seguidas
  // (recesso). Sem candidato no horizonte ⇒ falha aberta, como antes.
  for (let offset = 0; offset <= 40; offset += 1) {
    const dia = (local.dia + offset) % 7;
    if (!janela.weekdays.includes(dia)) continue;
    if (ehFeriadoDaJanela(janela, somarDias(hoje, offset))) continue;
    if (offset === 0 && local.minutos >= inicio) continue; // hoje a janela já passou
    const minutosAteAbrir = offset * 24 * 60 + inicio - local.minutos;
    if (minutosAteAbrir > 0) return minutosAteAbrir * 60_000;
  }

  return null; // inalcançável com weekdays não-vazio; falha aberta por precaução
}

/**
 * Início do PERÍODO FECHADO vigente — o instante em que a janela passou de
 * aberta para fechada, o mais recente que já aconteceu (#1926).
 *
 * É a régua de "uma vez por contato por período fechado": o aviso de fora do
 * horário só vale de novo quando a janela ABRIU e FECHOU outra vez. Sem esta
 * função o critério viraria "desde a última mensagem", que não é período nenhum
 * — quem escreve às 22h01 receberia outro aviso às 22h40.
 *
 * A conta é em minutos de relógio de parede, como `msAteAJanelaAbrir`: o Brasil
 * não tem DST hoje e o job reavalia a cada turno, então uma virada de horário
 * desloca o alvo em no máximo 1h em vez de pular o período.
 *
 * `null` = não deu para determinar (fuso/torto/sem candidato em 8 dias) — quem
 * chama NÃO envia aviso, porque sem régua não dá para prometer "só uma vez".
 */
export function inicioDoPeriodoFechado(janela: JanelaDeAtendimento, agora: Date): Date | null {
  let local: { dia: number; minutos: number };
  try {
    local = relogioLocal(janela.timezone, agora);
  } catch {
    return null; // falha aberta: sem relógio local não há período
  }

  const fim = minutosDe(janela.end);
  if (fim === null) return null;

  // Volta até 8 dias (um ciclo inteiro + 1) procurando o último dia da janela
  // cujo FECHAMENTO (end) já passou. `minutosDesdeOFechamento < 0` no primeiro
  // candidato = a janela fecha HOJE mais tarde (ou ainda não abriu hoje).
  for (let voltas = 0; voltas <= 7; voltas += 1) {
    const dia = (local.dia - voltas + 14) % 7;
    if (!janela.weekdays.includes(dia)) continue;
    const minutosDesdeOFechamento = local.minutos - fim + voltas * 24 * 60;
    if (minutosDesdeOFechamento < 0) continue;
    // Base no MINUTO cheio: `relogioLocal` conta minutos inteiros, e somar isso
    // a um `agora` com segundos fazia o início herdar os segundos — a chave do
    // aviso mudava a cada mensagem e o "uma vez por período" nunca casava.
    const agoraNoMinuto = Math.floor(agora.getTime() / 60_000) * 60_000;
    return new Date(agoraNoMinuto - minutosDesdeOFechamento * 60_000);
  }

  return null;
}
