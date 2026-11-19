"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import * as React from "react";
import Link from "next/link";

import { EvolutionGaps } from "@/components/ai/EvolutionGaps";
import { EvolutionTimeline } from "@/components/ai/EvolutionTimeline";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { Skeleton } from "@/components/ui/skeleton";
import { useEvolution } from "@/hooks/ai/useEvolution";
import type { EvolutionPayload } from "@/lib/ai/evolution/aggregate";
import { useT } from "@/hooks/i18n/useT";

/**
 * O painel responde UMA pergunta do dono do negócio: "o que meu agente aprendeu
 * este mês, e o que melhorou?". Por isso a tela é uma narrativa em quatro
 * blocos, nesta ordem — aprendeu → fez → mudou o resultado → o que ainda trava —
 * e não uma grade de indicadores.
 *
 * Base E: os três primeiros blocos são três colunas de cartões de número lado a
 * lado (uma embaixo da outra em tela estreita); embaixo vêm o custo, a linha do
 * tempo do aprendizado com os assuntos e as habilidades, e o que está travando.
 * Os gráficos de linha viraram o número do período com as barrinhas por dia.
 *
 * Regra de escrita: TODO número leva uma frase dizendo o que ele significa.
 * Quem construiu o sistema entende "handoff rate"; o dono da clínica entende
 * "casos que precisaram de uma pessoa". A tela é escrita para o segundo.
 */

// DÓLAR: `outcome.cost_cents` vem de `llm_calls`, que `pricing.ts` grava em centavo de USD.
const usd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" });

/**
 * O bloco se chama "o que MUDOU", mas o payload traz um período só — não há
 * comparação embutida. Em vez de prometer uma variação que a tela não calcula,
 * a descrição diz como o dono do negócio consegue a comparação com as próprias
 * mãos. Prometer a mais é o defeito que esta fase passou o dia consertando.
 */
const DESCRICAO_RESULTADO =
  "O que aconteceu com os seus negócios neste período. Para saber se melhorou, mude as datas acima e compare com o mês anterior.";

/**
 * Os três primeiros números deste bloco vêm de `lead_state_transitions`, e o
 * ÚNICO escritor dessa tabela no repo é a máquina de estados do agente
 * (`lib/agent-engine/agent/lead-state.ts`). Atendente arrastando cartão no
 * Kanban não gera linha nenhuma ali. Sem esta ressalva, um mês em que a equipe
 * fechou doze negócios na mão apareceria como "0" num bloco chamado "o que
 * mudou no resultado" — e o dono do negócio concluiria que o mês foi zero.
 *
 * O vocabulário também é deliberado: o bloco 4 usa "funil"/"etapa" para
 * `crm_pipelines`/`crm_stages` e "passo do atendimento" para o estado do agente.
 * Chamar isto de "avanço no funil" faria a mesma tela dizer que os cartões
 * andaram e que os cartões não andam.
 */
const SIGNIFICA_GANHOS =
  "Clientes que o agente marcou como fechados. Negócio que a sua equipe fechou na mão, movendo o cartão no quadro, não entra aqui.";
const SIGNIFICA_PERDIDOS =
  "Clientes que o agente marcou como perdidos — contraponto necessário, porque ganhos sem perdidos ao lado enganam. Também não conta o que a sua equipe marcou na mão.";
/**
 * "Avanço" prometeria DIREÇÃO, e o dado não tem: `stage_transitions` é o total
 * de transições, e o grafo do funil do agente permite `qualquer → lost`. Num mês
 * de 1 ganho e 5 perdas, 6 das transições seriam justamente os desfechos — e 5
 * delas, perdas contadas como avanço. A redação neutra é a única fiel.
 */
const SIGNIFICA_MUDANCAS =
  "Quantas vezes o agente registrou que um cliente mudou de passo no atendimento — o sinal de que a conversa andou, e não só aconteceu. Inclui as mudanças para fechado e para perdido, então não leia como só progresso. Cartão movido à mão no quadro não entra aqui.";

/**
 * O numerador soma DUAS fontes com garantias diferentes: o runtime atual
 * deduplica por episódio aberto; o antigo só ignora repetição dentro de 5s com a
 * mesma razão. "Conta uma vez só" seria verdade para metade do número, e "modo
 * antigo do sistema" seria jargão que o dono da clínica não sabe se o afeta — a
 * frase entrega a CONSEQUÊNCIA (leia como estimativa) e para por aí.
 */
const SIGNIFICA_AJUDA =
  "Conversas que o agente passou para um atendente humano, a cada 100 mensagens recebidas. Leia como estimativa: no geral o mesmo caso conta uma vez só, mesmo que o cliente peça ajuda várias vezes, mas em parte dos atendimentos ele pode contar mais de uma.";

/**
 * Uma ajuda em 5.000 mensagens é 0,02 a cada 100 — com uma casa decimal isso
 * vira "0", que lê como "nunca precisou de gente". É o mesmo zero lisonjeiro
 * dos outros números do bloco, só que produzido pelo formatador. Exportada por
 * ser o único jeito de alcançar o ramo `< 0,1`: a org de prova não o produz.
 */
export function taxaDeAjuda(rate: number, t: (texto: string) => string = (texto) => texto): string {
  if (rate <= 0) return "0";
  const porCem = rate * 100;
  if (porCem < 0.1) return t("menos de 0,1 a cada 100");
  return `${porCem.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${t("a cada 100")}`;
}

/**
 * Sem atendimento nenhum no período, "0 casos precisaram de uma pessoa" LÊ como
 * "sua IA deu conta de tudo" — a mentira mais lisonjeira que este bloco poderia
 * contar, e a mais fácil de acreditar. O zero continua lá (é o valor certo); o
 * que muda é a frase que diz do que ele é feito.
 */
const DESCRICAO_RESULTADO_SEM_ATIVIDADE =
  'Não houve atendimento neste período, então os zeros abaixo querem dizer "nada aconteceu", e não "foi mal". Mude as datas acima para um período com movimento.';

/**
 * A escolha da descrição olha SÓ `messages_received`, e recebe o `outcome`
 * inteiro de propósito: é o que torna sabotável — se alguém voltar a somar
 * `cost_cents` aqui, o teste fica vermelho.
 *
 * O guarda anterior usava custo como SUBSTITUTO de "houve atendimento", e
 * substituto não é evidência: `llm_calls` inclui `connection_test` (script de
 * ops) e as chamadas do flywheel, cujo cron julga turnos PASSADOS e carimba o
 * custo no dia em que rodou. Num período sem atendimento nenhum, o custo do cron
 * apagaria justamente a ressalva que existe para impedir a leitura lisonjeira.
 * O fato exato já era calculado na rota; só faltava chegar ao payload.
 */
export function descricaoResultado(
  outcome: EvolutionPayload["outcome"],
  t: (texto: string) => string = (texto) => texto,
): string {
  return t(outcome.messages_received > 0 ? DESCRICAO_RESULTADO : DESCRICAO_RESULTADO_SEM_ATIVIDADE);
}

function num(n: number): string {
  return n.toLocaleString("pt-BR");
}

function diaCurto(s: string, idioma: string): string {
  return new Date(`${s}T00:00:00Z`).toLocaleDateString(idioma, {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

type Serie = Array<{ day: string; value: number }>;

/** Uma coluna da narrativa: o título do bloco, a frase que o explica e os cartões. */
function Bloco({
  titulo,
  descricao,
  children,
  testId,
  className,
  emColunas = false,
}: {
  titulo: string;
  descricao: string;
  children: React.ReactNode;
  testId: string;
  className?: string;
  /**
   * Uma das três colunas lado a lado. Na tela larga o bloco usa as linhas da
   * grade de fora (`subgrid`): o título com a frase numa linha e os cartões na
   * outra, para os cartões das três colunas começarem na mesma altura mesmo
   * quando a frase de uma coluna tem mais linhas que a das outras.
   */
  emColunas?: boolean;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col gap-3 ${emColunas ? "xl:row-span-2 xl:grid xl:grid-rows-subgrid xl:gap-y-3" : ""} ${className ?? ""}`}
      data-testid={testId}
    >
      <div>
        <h3 className="ds-titulo-de-cartao text-foreground">{titulo}</h3>
        <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{descricao}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * O cartão de número desta tela. Com `valor` é o `CartaoDeNumero` da fundação;
 * sem `valor` (ainda carregando) é o mesmo desenho com o número em esqueleto e
 * a MESMA frase embaixo, para o cartão já nascer com a altura que vai ter. O
 * `carregando` do `CartaoDeNumero` esconde a frase de apoio, e a tela pularia
 * quando o número chegasse.
 */
function Numero({
  rotulo,
  valor,
  significa,
  extra,
  comprido = false,
}: {
  rotulo: string;
  /** Sem valor, o cartão mostra que está carregando. */
  valor: string | undefined;
  /** O que o número quer dizer. Nunca opcional: número sozinho não informa. */
  significa: string;
  /** O que vem embaixo da frase: as barrinhas por dia ou o vazio que ensina. */
  extra?: React.ReactNode;
  /**
   * O valor que chega é dinheiro ("US$ 2,86"): o `CartaoDeNumero` desenha um
   * degrau menor (`data-comprido`), e o esqueleto já nasce nessa altura.
   */
  comprido?: boolean;
}) {
  if (valor !== undefined) {
    return <CartaoDeNumero rotulo={rotulo} valor={valor} apoio={significa} selo={extra} />;
  }
  return (
    <div className="block min-w-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5" aria-busy>
      <p className="text-[15px] leading-snug font-medium text-foreground lg:text-sm">{rotulo}</p>
      <div className="mt-2">
        {/* A altura do número que chega (`ds-numero-grande`, altura de linha 1):
            40px no celular, 36px do tablet para cima; dinheiro desce um degrau. */}
        <Skeleton className={comprido ? "h-[31px] w-24 md:h-8" : "h-10 w-20 md:h-9"} />
        <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">{significa}</p>
        {extra ? <div className="mt-2 flex flex-wrap gap-1.5">{extra}</div> : null}
      </div>
    </div>
  );
}

/**
 * Estado vazio que ENSINA. Um traço mudo aqui seria falha de produto: num tenant
 * recém-instalado o vazio é a REGRA, não a exceção, e é a primeira coisa que o
 * dono do negócio vê. Então o vazio diz o que é aquilo, por que está vazio, e
 * qual é a tela onde ele deixa de estar.
 */
function Vazio({
  texto,
  acoes,
}: {
  texto: string;
  acoes?: Array<{ href: string; label: string }>;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-[13px] leading-relaxed text-muted-foreground">{texto}</p>
      {acoes && acoes.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {acoes.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className="text-sm font-medium text-accent underline-offset-4 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
            >
              {a.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * As barrinhas por dia: a forma do período embaixo do número. Trilho claro e
 * preenchimento no grau 500, como no desenho. O valor de cada dia mora no
 * `title` da barra; o total é o número grande do cartão.
 */
function BarrasPorDia({ dados }: { dados: Serie }) {
  const tagDoIdioma = useTagDeIdioma();
  const teto = Math.max(1, ...dados.map((p) => p.value));
  // Período comprido não cabe com folga entre as barras: o respiro encolhe.
  const respiro = dados.length <= 14 ? "gap-1.5" : dados.length <= 31 ? "gap-0.5" : "gap-0";
  return (
    <div
      aria-hidden
      className={`flex h-10 w-full min-w-40 items-stretch ${respiro}`}
      data-testid="barras-por-dia"
    >
      {dados.map((p) => (
        <span
          key={p.day}
          title={`${diaCurto(p.day, tagDoIdioma)}: ${num(p.value)}`}
          className="flex min-w-0 flex-1 items-end overflow-hidden rounded-full bg-trilho"
        >
          <span
            className="block w-full rounded-full bg-accent-500"
            style={{ height: p.value > 0 ? `${Math.max(12, (p.value / teto) * 100)}%` : "0%" }}
          />
        </span>
      ))}
    </div>
  );
}

/** Número do período com a série por dia embaixo, ou o vazio que ensina. */
function NumeroDeSerie({
  rotulo,
  significa,
  dados,
  vazio,
}: {
  rotulo: string;
  significa: string;
  /** Sem dados, o cartão mostra que está carregando. */
  dados: Serie | undefined;
  vazio: React.ReactNode;
}) {
  if (!dados) {
    return (
      <Numero
        rotulo={rotulo}
        valor={undefined}
        significa={significa}
        extra={<Skeleton className="h-10 w-full" />}
      />
    );
  }
  const total = dados.reduce((acc, p) => acc + p.value, 0);
  return (
    <Numero
      rotulo={rotulo}
      valor={num(total)}
      significa={significa}
      extra={total > 0 ? <BarrasPorDia dados={dados} /> : vazio}
    />
  );
}

function Ranking({
  titulo,
  significa,
  contagem,
  vazio,
}: {
  titulo: string;
  significa: string;
  /** Sem contagem, o cartão mostra que está carregando. */
  contagem: Record<string, number> | undefined;
  vazio: React.ReactNode;
}) {
  const linhas = Object.entries(contagem ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maior = linhas[0]?.[1] ?? 0;
  return (
    <Card className="p-4 sm:p-5" aria-busy={!contagem || undefined}>
      <h4 className="text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
        {titulo}
      </h4>
      <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{significa}</p>
      {!contagem ? (
        <div className="mt-3 flex flex-col gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : linhas.length === 0 ? (
        <div className="mt-3">{vazio}</div>
      ) : (
        <ul className="mt-3 flex flex-col gap-2.5">
          {linhas.map(([nome, qtd]) => (
            <li key={nome} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm text-foreground" title={nome}>
                  {nome}
                </span>
                <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                  {num(qtd)}
                </span>
              </div>
              <BarraDeProgresso valor={qtd} maximo={maior} rotulo={nome} className="h-2" />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** A pílula de uma data do período: rótulo e campo dentro da mesma cápsula. */
const PILULA_DE_DATA =
  "flex min-w-0 flex-1 items-center gap-2 rounded-full bg-surface pr-2 pl-4 text-[13px] font-medium text-muted-foreground shadow-xs focus-within:ring-2 focus-within:ring-ring md:flex-none";
const DATA_NA_PILULA =
  "h-11 min-w-0 flex-1 border-0 bg-transparent px-0 text-base text-foreground shadow-none focus-visible:ring-0 md:text-sm lg:h-9";

/**
 * O resumo do celular, como no desenho: uma frase por coluna, com os números
 * em azul, e o custo numa pílula. Só os números que a rota já devolve, cada um
 * como está nos cartões abaixo, sem somar um com o outro. Os cartões continuam
 * embaixo, com o que cada número quer dizer.
 */
function ResumoNoCelular({ payload }: { payload: EvolutionPayload | undefined }) {
  const t = useT();
  const soma = (s: Serie) => s.reduce((a, p) => a + p.value, 0);
  // Carregando, as frases já estão no lugar com o número em esqueleto: antes o
  // resumo só nascia com o dado e empurrava a tela inteira para baixo (o salto
  // de tela medido no celular).
  const n = (v: number) =>
    payload ? (
      <strong className="font-bold text-accent-700 tabular-nums">{num(v)}</strong>
    ) : (
      <span
        aria-hidden
        className="ds-esqueleto inline-block h-[0.8em] w-[1ch] rounded-sm align-baseline"
      />
    );
  const regras = payload?.learned.memory_entries ?? 0;
  const melhorias = payload?.learned.proposals_applied ?? 0;
  const habilidades = payload?.learned.skills_installed ?? 0;
  const usos = payload ? soma(payload.activity.series.skill_activations) : 0;
  const consultas = payload ? soma(payload.activity.series.knowledge_searches) : 0;
  const ganhos = payload?.outcome.won ?? 0;
  const frase =
    "rounded-xl bg-surface p-4 text-lg font-bold leading-tight tracking-[-0.015em] text-foreground shadow-sm";
  return (
    <section
      className="flex flex-col gap-2.5 md:hidden"
      aria-label={t("Resumo do período")}
      aria-busy={!payload || undefined}
      data-testid={payload ? "evolution-resumo" : undefined}
    >
      <p className={frase}>
        {t("Aprendeu")} {n(regras)} {regras === 1 ? t("regra") : t("regras")}, {n(melhorias)}{" "}
        {melhorias === 1 ? t("melhoria") : t("melhorias")} {t("e")} {n(habilidades)}{" "}
        {habilidades === 1 ? t("habilidade") : t("habilidades")}
      </p>
      <p className={frase}>
        {t("Fez")} {n(usos)} {usos === 1 ? t("uso de habilidade") : t("usos de habilidade")}{" "}
        {t("e")} {n(consultas)} {consultas === 1 ? t("consulta") : t("consultas")}
      </p>
      <p className={frase}>
        {t("Fechou")} {n(ganhos)} {ganhos === 1 ? t("negócio sozinho") : t("negócios sozinho")}
      </p>
      <p className="rounded-xl bg-surface px-4 py-3 text-center text-base text-muted-foreground shadow-sm">
        {t("Custo")}{" "}
        {payload ? (
          <strong className="font-bold text-accent-700 tabular-nums">
            {usd.format(payload.outcome.cost_cents / 100)}
          </strong>
        ) : (
          <span
            aria-hidden
            className="ds-esqueleto inline-block h-[0.8em] w-[4.5ch] rounded-sm align-baseline"
          />
        )}
      </p>
    </section>
  );
}

/**
 * O período em duas pílulas com o rótulo dentro, como o do Faturamento. A
 * explicação vai para o leitor de tela: em bloco visível ela empurrava os
 * números para baixo. `prefixo` separa os ids das duas cópias (cabeçalho no
 * computador, alto da tela no celular), que nunca aparecem juntas.
 */
function Periodo({
  prefixo,
  className,
  from,
  to,
  onFrom,
  onTo,
}: {
  prefixo: string;
  className?: string;
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
}) {
  const t = useT();
  return (
    <form
      aria-label={t("Período analisado")}
      aria-describedby={`${prefixo}-periodo-explica`}
      className={`flex flex-wrap items-center gap-2 ${className ?? ""}`}
      onSubmit={(e) => e.preventDefault()}
    >
      <p id={`${prefixo}-periodo-explica`} className="sr-only">
        {t(
          "Todos os números desta página são só deste intervalo. Mude as datas para comparar um mês com o outro.",
        )}
      </p>
      <label htmlFor={`${prefixo}-de`} className={PILULA_DE_DATA}>
        {t("De")}
        <Input
          id={`${prefixo}-de`}
          type="date"
          className={DATA_NA_PILULA}
          value={from}
          max={to}
          onChange={(e) => onFrom(e.target.value)}
        />
      </label>
      <label htmlFor={`${prefixo}-ate`} className={PILULA_DE_DATA}>
        {t("Até")}
        <Input
          id={`${prefixo}-ate`}
          type="date"
          className={DATA_NA_PILULA}
          value={to}
          min={from}
          onChange={(e) => onTo(e.target.value)}
        />
      </label>
    </form>
  );
}

export function EvolutionClient({ defaultRange }: { defaultRange: { from: string; to: string } }) {
  const t = useT();
  const [from, setFrom] = React.useState(defaultRange.from);
  const [to, setTo] = React.useState(defaultRange.to);
  const q = useEvolution({ from, to });

  return (
    <div className="flex flex-col gap-6">
      {/* No computador o período mora no cabeçalho, à direita das abas, como o
          "+ Lançamento" do Faturamento: numa linha só dele, alinhado à direita,
          ele empurrava os números 52px para baixo. No celular o cabeçalho só
          leva o botão principal, e o período segue aqui, no alto da tela. */}
      <NoCabecalho>
        <Periodo
          prefixo="evolution-cabecalho"
          className="max-md:hidden"
          from={from}
          to={to}
          onFrom={setFrom}
          onTo={setTo}
        />
      </NoCabecalho>
      <Periodo
        prefixo="evolution"
        className="md:hidden"
        from={from}
        to={to}
        onFrom={setFrom}
        onTo={setTo}
      />

      {q.error ? (
        <Card className="p-5 text-sm" data-testid="evolution-erro">
          {t(
            "Não conseguimos carregar os números agora. Recarregue a página em alguns instantes — se continuar assim, avise quem cuida da sua instalação.",
          )}
        </Card>
      ) : (
        <Conteudo payload={q.data} />
      )}
    </div>
  );
}

/**
 * Sem `payload` é o carregamento: os mesmos blocos, com os rótulos e as frases
 * que não dependem do dado e os números em esqueleto. Assim o que chega ocupa o
 * lugar que já estava reservado.
 */
function Conteudo({ payload }: { payload: EvolutionPayload | undefined }) {
  const t = useT();
  const learned = payload?.learned;
  const activity = payload?.activity;
  const outcome = payload?.outcome;

  const soma = (s: Serie) => s.reduce((a, p) => a + p.value, 0);
  // Contagens SEPARADAS, não um booleano só: cada frase de "nada travando" é uma
  // afirmação sobre uma fonte diferente, e um guarda único as autorizaria todas
  // com a evidência de uma. Ver o comentário em EvolutionGaps.
  const buscas = activity ? soma(activity.series.knowledge_searches) : 0;
  const decisoes = activity ? soma(activity.series.router_decisions) : 0;
  const valor = (n: number | undefined) => (n === undefined ? undefined : num(n));

  return (
    <div
      className="flex flex-col gap-6"
      aria-busy={!payload || undefined}
      data-testid={payload ? "evolution-conteudo" : "evolution-carregando"}
    >
      <ResumoNoCelular payload={payload} />

      {/* `gap-y-3` na tela larga: é o vão entre o título da coluna e os cartões,
          que agora são linhas da mesma grade (ver `emColunas`). */}
      <div className="grid gap-6 xl:grid-cols-3 xl:gap-y-3">
        <Bloco
          emColunas
          testId="bloco-aprendeu"
          titulo={t("O que aprendeu")}
          descricao={t("Tudo o que entrou na cabeça dele neste período, e de onde veio.")}
        >
          {/* `content-start`: os cartões ficam na altura do que dizem, em vez de
              esticar até a coluna mais alta das três. */}
          <div className="grid content-start gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <Numero
              rotulo={t("Regras que você ensinou")}
              valor={valor(learned?.memory_entries)}
              significa={t(
                "Instruções publicadas na Memória da IA. Valem para toda conversa, de todos os agentes.",
              )}
            />
            <Numero
              rotulo={t("Melhorias que você aprovou")}
              valor={valor(learned?.proposals_applied)}
              significa={t(
                "Sugestões que o sistema tirou dos próprios atendimentos e que você revisou e aceitou.",
              )}
            />
            <Numero
              rotulo={t("Habilidades instaladas")}
              valor={valor(learned?.skills_installed)}
              significa={t(
                "Skills que o agente passou a carregar quando a conversa pede — por exemplo, fechar um agendamento.",
              )}
            />
          </div>
        </Bloco>

        <Bloco
          emColunas
          testId="bloco-fez"
          titulo={t("O que fez")}
          descricao={t(
            "O trabalho do dia a dia: quantas vezes ele usou cada recurso que você deu a ele.",
          )}
        >
          <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <NumeroDeSerie
              rotulo={t("Habilidades usadas")}
              significa={t(
                "Quantas vezes o agente puxou uma habilidade especializada para dar conta da conversa.",
              )}
              dados={activity?.series.skill_activations}
              vazio={
                <Vazio
                  texto={t(
                    "Nenhuma habilidade foi usada. Ou o agente ainda não tem nenhuma instalada, ou as conversas do período não pediram nenhuma.",
                  )}
                  acoes={[{ href: "/app/ai/skills", label: t("Ver habilidades disponíveis") }]}
                />
              }
            />
            <NumeroDeSerie
              rotulo={t("Conversas encaminhadas")}
              significa={t(
                "Quantas vezes o sistema leu o que o cliente queria e escolheu qual atendimento devia responder.",
              )}
              dados={activity?.series.router_decisions}
              vazio={
                <Vazio
                  texto={t(
                    "Nenhuma conversa foi encaminhada. Isso só acontece em números que têm um roteador configurado — sem ele, tudo cai no atendimento padrão.",
                  )}
                  acoes={[{ href: "/app/ai/routers", label: t("Configurar um roteador") }]}
                />
              }
            />
            <NumeroDeSerie
              rotulo={t("Consultas aos seus materiais")}
              significa={t(
                "Quantas vezes o agente foi procurar a resposta no que você escreveu, em vez de improvisar.",
              )}
              dados={activity?.series.knowledge_searches}
              vazio={
                <Vazio
                  texto={t(
                    "O agente não consultou seus materiais. Ou não há nada publicado na base de conhecimento, ou as conversas não chegaram a precisar.",
                  )}
                  acoes={[{ href: "/app/ai/knowledge/sources", label: t("Publicar material") }]}
                />
              }
            />
            {/* Série SEPARADA de propósito (#1877): a busca de quem atende não é
                trabalho do agente nem pergunta de cliente, e somá-la ao cartão
                acima faria o painel mentir sobre os dois. */}
            <NumeroDeSerie
              rotulo={t("Consultas da equipe ao acervo")}
              significa={t(
                "Quantas vezes alguém da equipe perguntou ao acervo pela caixa ao lado da conversa. Não entra nos números do agente.",
              )}
              dados={activity?.series.knowledge_searches_equipe}
              vazio={
                <Vazio
                  texto={t("Ninguém da equipe consultou o acervo pela conversa neste período.")}
                  acoes={[{ href: "/app/inbox", label: t("Ver conversas") }]}
                />
              }
            />
          </div>
        </Bloco>

        <Bloco
          emColunas
          testId="bloco-resultado"
          titulo={t("O que mudou")}
          descricao={outcome ? descricaoResultado(outcome, t) : t(DESCRICAO_RESULTADO)}
        >
          <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <Numero
              rotulo={t("Negócios fechados pelo agente")}
              valor={valor(outcome?.won)}
              significa={t(SIGNIFICA_GANHOS)}
            />
            <Numero
              rotulo={t("Negócios perdidos pelo agente")}
              valor={valor(outcome?.lost)}
              significa={t(SIGNIFICA_PERDIDOS)}
            />
            <Numero
              rotulo={t("Mudanças de passo no atendimento")}
              valor={valor(outcome?.stage_transitions)}
              significa={t(SIGNIFICA_MUDANCAS)}
            />
            <Numero
              rotulo={t("Casos que precisaram de uma pessoa")}
              valor={outcome ? taxaDeAjuda(outcome.handoff_rate, t) : undefined}
              significa={t(SIGNIFICA_AJUDA)}
            />
          </div>
        </Bloco>
      </div>

      {/* O custo fecha a narrativa numa faixa só, como no desenho. */}
      <div data-testid="evolution-custo">
        <Numero
          rotulo={t("Custo da IA no período")}
          valor={outcome ? usd.format(outcome.cost_cents / 100) : undefined}
          comprido
          significa={t("O que você pagou aos provedores de IA para tudo isto acontecer.")}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-4 sm:p-5 lg:col-span-2" data-testid="evolution-linha-do-tempo">
          <h3 className="ds-titulo-de-cartao text-foreground">
            {t("Linha do tempo do aprendizado")}
          </h3>
          <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
            {t(
              "Cada linha é uma coisa nova que o agente passou a saber, na ordem em que aconteceu.",
            )}
          </p>
          <div className="mt-4">
            {!learned ? (
              <EvolutionTimeline items={[]} carregando />
            ) : learned.timeline.length === 0 ? (
              // Um só texto, e não dois: a linha do tempo é montada das MESMAS três
              // fontes dos três contadores acima, então `timeline.length === 0` é
              // equivalente a "os três contadores são zero". O ramo "aprendeu algo
              // mas não tem data" era inalcançável.
              <Vazio
                texto={t(
                  "Seu agente ainda não aprendeu nada neste período. Ele aprende de três jeitos: você publica uma regra na Memória da IA, aprova uma sugestão de melhoria na aba Propostas do agente, ou instala uma habilidade em Skills da IA.",
                )}
                acoes={[
                  { href: "/app/ai/memory", label: t("Publicar uma regra") },
                  { href: "/app/ai/agents", label: t("Ver sugestões de melhoria") },
                  { href: "/app/ai/skills", label: t("Instalar uma habilidade") },
                ]}
              />
            ) : (
              <EvolutionTimeline items={learned.timeline} />
            )}
          </div>
        </Card>
        <div className="flex min-w-0 flex-col gap-4">
          <Ranking
            titulo={t("Habilidades mais usadas")}
            significa={t("Onde o agente mais precisou de conhecimento especializado.")}
            contagem={activity?.by_skill}
            vazio={
              <Vazio
                texto={t(
                  "Nenhuma habilidade foi usada neste período, então não há o que ranquear.",
                )}
                acoes={[{ href: "/app/ai/skills", label: t("Ver habilidades disponíveis") }]}
              />
            }
          />
          <Ranking
            titulo={t("Assuntos mais procurados")}
            significa={t(
              "O que os clientes mais quiseram, segundo o que o roteador entendeu de cada conversa.",
            )}
            contagem={activity?.by_intent}
            vazio={
              <Vazio
                texto={t(
                  "Nenhuma conversa foi classificada por assunto. Os assuntos são os que você cadastra no roteador do seu número.",
                )}
                acoes={[{ href: "/app/ai/routers", label: t("Cadastrar assuntos") }]}
              />
            }
          />
        </div>
      </div>

      <Bloco
        testId="bloco-travando"
        titulo={t("O que está travando")}
        descricao={t(
          "Cada linha aqui é uma coisa que está limitando seu agente, e o que fazer a respeito — às vezes você mesmo, às vezes quem cuida da sua instalação.",
        )}
      >
        {payload ? (
          <EvolutionGaps gaps={payload.gaps} buscas={buscas} decisoes={decisoes} />
        ) : (
          <Skeleton className="h-20 w-full rounded-xl" />
        )}
      </Bloco>
    </div>
  );
}
