"use client";
import { TituloDaAgenda } from "@/components/agenda/TituloDaAgenda";
import { AgendasConectadas } from "@/components/agenda/AgendasConectadas";
import { PrazosDePresenca } from "@/components/agenda/PrazosDePresenca";
import { AgendaDosColegas } from "@/components/agenda/AgendaDosColegas";
import { MeetComAcessoAberto } from "@/components/agenda/MeetComAcessoAberto";
import { ClientePelaAgenda } from "@/components/agenda/ClientePelaAgenda";
import { DiasBloqueados } from "@/components/agenda/DiasBloqueados";
import { ConfiguracaoDoServico } from "@/components/agenda/ConfiguracaoDoServico";

import { useMoedaDaOrgAtiva } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { MOEDA_PADRAO, parseReaisToCents } from "@/lib/money";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty/EmptyState";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CalendarBlank, CaretLeft, CaretRight, Gear, Plus, WarningOctagon } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { LOCAIS_DE_ATENDIMENTO } from "@/lib/agenda/locais";
import {
  TETO_DE_LEMBRETES_EXTRAS,
  deMinutos,
  desempacotarLembretes,
  empacotarLembretes,
  lerPassosDoFormulario,
  minutosLivres,
  paraMinutos,
  type UnidadeDeAntecedencia,
} from "@/lib/agenda/lembretes";
import { apiClient } from "@/lib/api/client";

export interface TipoRow {
  service_enabled?: boolean;
  booking_mode?: string;
  service_capacity?: number | null;
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  duration_minutes: number;
  location_kind: string;
  location_details: string | null;
  default_owner_user_id: string | null;
  requires_confirmation: boolean;
  is_active: boolean;
  reminder_enabled: boolean;
  reminder_channel_session_id?: string | null;
  reminder_minutes_before: number;
  reminder_extra_offsets_minutes: number[] | null;
  reminder_body: string | null;
  reminder_bodies: Record<string, string> | null;
  default_price_cents: number | null;
}

/**
 * As dez do CHECK da tabela, com o nome que o dono do negócio usa.
 *
 * ⚠️ O VALOR é o do banco e o RÓTULO é da tela — e os dois não se misturam. A
 * tabela guarda `reuniao` sem acento porque é chave; quem lê vê "Reunião". Se o
 * rótulo virasse valor, o CHECK recusaria e a recusa apareceria como erro
 * interno para quem está usando.
 */
const CATEGORIAS: Array<{ valor: string; rotulo: string }> = [
  { valor: "consulta", rotulo: "Consulta" },
  { valor: "procedimento", rotulo: "Procedimento" },
  { valor: "retorno", rotulo: "Retorno" },
  { valor: "visita", rotulo: "Visita" },
  { valor: "vistoria", rotulo: "Vistoria" },
  { valor: "reuniao", rotulo: "Reunião" },
  { valor: "call", rotulo: "Call" },
  { valor: "orcamento", rotulo: "Orçamento" },
  { valor: "demonstracao", rotulo: "Demonstração" },
  { valor: "outro", rotulo: "Outro" },
];

// Fonte única: a tela que MARCA precisa do mesmo vocabulário, e copiá-lo para lá
// faria uma das duas mostrar o código cru no dia em que um valor entrasse no
// CHECK do banco. Ver o cabeçalho de `lib/agenda/locais.ts`.
const LOCAIS = LOCAIS_DE_ATENDIMENTO;

const rotuloDe = (lista: ReadonlyArray<{ valor: string; rotulo: string }>, valor: string) =>
  lista.find((c) => c.valor === valor)?.rotulo ?? valor;

/**
 * As classes dos campos (base E). Os campos continuam nativos de propósito: o
 * formulário de edição lê os valores por `FormData`, e os testes escolhem opção
 * em `<select>` de verdade.
 */
const CAMPO_ALTO =
  "min-h-11 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-base text-text outline-hidden transition-[border-color,box-shadow] hover:border-neutral-400 focus-visible:border-accent-500 focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-55 md:text-[15px] lg:min-h-9 lg:text-sm";
const CAMPO = cn(CAMPO_ALTO, "lg:h-9 lg:min-h-0");
const ROTULO = "flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-muted-foreground";
const SUMARIO =
  "flex min-h-14 cursor-pointer list-none items-center lg:min-h-12 justify-between gap-3 rounded-xl px-4 text-[15px] font-semibold text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden lg:text-sm";
const SETA_DO_SUMARIO =
  "size-4 shrink-0 text-neutral-400 transition-transform duration-fast group-open:rotate-90";

/**
 * O ponto do tipo: azul quando o tipo está ativo, cinza quando desativado.
 *
 * O tipo não tem cor gravada, e na grade da Agenda a cor é de QUEM atende, não
 * do tipo. Um ponto colorido por tipo prometeria uma legenda que não existe.
 */
function PontoDoTipo({ tipo, className }: { tipo: TipoRow; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2.5 shrink-0 rounded-full",
        tipo.is_active ? "bg-accent-500" : "bg-neutral-400",
        className,
      )}
    />
  );
}

interface Rascunho {
  name: string;
  category: string;
  duration_minutes: number;
  location_kind: string;
  default_owner_user_id: string;
}

const VAZIO: Rascunho = {
  name: "",
  category: "consulta",
  duration_minutes: 30,
  location_kind: "in_person",
  default_owner_user_id: "",
};

/**
 * O LEMBRETE DO COMPROMISSO — a lista que faltava.
 *
 * O cron `agenda-reminder` lê `reminder_enabled` e os degraus desde o
 * `99c33257`, e a tela só deixava UM texto compartilhado e no máximo um extra
 * (mais dois escondidos numa caixa de vírgulas). Cada aviso agora é um cartão:
 * antecedência + mensagem. Quantos o operador quiser (teto de segurança no
 * CHECK, não na operação).
 *
 * ⚠️ **CAMPO DESABILITADO NÃO ENTRA NO `FormData`, e isso é o desenho.** Com o
 * aviso desligado o `PATCH` manda `reminder_enabled: false` e OMITE os degraus:
 * a lista guardada fica intacta para quando alguém religar, em vez de ser
 * sobrescrita por um valor que a tela não deixou ninguém escolher.
 */
type CartaoDeLembrete = {
  id: string;
  quantidade: number;
  unidade: UnidadeDeAntecedencia;
  body: string;
};

export interface CanalParaLembrete {
  id: string;
  nome: string;
}

function LembreteDoCompromisso({
  tipo,
  canais,
  erroCanais,
}: {
  tipo: TipoRow;
  canais: CanalParaLembrete[];
  erroCanais: string | null;
}) {
  const t = useT();
  const [ligado, setLigado] = React.useState(tipo.reminder_enabled);
  const [cartoes, setCartoes] = React.useState<CartaoDeLembrete[]>(() =>
    desempacotarLembretes({
      reminder_minutes_before: tipo.reminder_minutes_before,
      reminder_extra_offsets_minutes: tipo.reminder_extra_offsets_minutes,
      reminder_body: tipo.reminder_body,
      reminder_bodies: tipo.reminder_bodies,
    }).map((p, i) => {
      const u = deMinutos(p.minutes);
      return {
        id: `r${i + 1}`,
        quantidade: u.quantidade,
        unidade: u.unidade,
        body: p.body,
      };
    }),
  );
  // Semente = quantos cartões já nasceram. Passar o valor inicial não lê
  // `.current` no render — é o que o lint recusa em `++seq.current` no
  // inicializador do `useState`.
  const seq = React.useRef(cartoes.length);

  function minutosDe(c: CartaoDeLembrete) {
    return paraMinutos(c.quantidade, c.unidade);
  }

  function atualizar(id: string, patch: Partial<CartaoDeLembrete>) {
    setCartoes((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function mudarUnidade(id: string, unidade: UnidadeDeAntecedencia) {
    setCartoes((cs) =>
      cs.map((c) => {
        if (c.id !== id) return c;
        const minutos = minutosDe(c);
        const quantidade =
          unidade === "dias"
            ? Math.max(1, Math.round(minutos / 1440))
            : unidade === "horas"
              ? Math.max(1, Math.round(minutos / 60))
              : minutos;
        return { ...c, unidade, quantidade };
      }),
    );
  }

  const teto = 1 + TETO_DE_LEMBRETES_EXTRAS;
  const passos = cartoes.map((c) => ({ minutes: minutosDe(c), body: c.body }));

  return (
    <div className="grid gap-4 border-t border-border pt-4">
      <label className="flex min-h-11 items-center gap-2.5 text-[15px] font-medium text-foreground lg:min-h-0 lg:text-sm">
        <input
          type="checkbox"
          name="reminder_enabled"
          checked={ligado}
          data-testid={`editar-lembrete-${tipo.id}`}
          onChange={(e) => setLigado(e.target.checked)}
          className="size-4 shrink-0 rounded-sm border-border accent-accent"
        />
        {t("Avisar o cliente antes do compromisso, pelo WhatsApp")}
      </label>
      <label className="grid gap-1.5 text-[13px] text-muted-foreground">
        {t("Canal para enviar os lembretes")}
        <select
          name="reminder_channel_session_id"
          disabled={!ligado || Boolean(erroCanais)}
          defaultValue={tipo.reminder_channel_session_id ?? ""}
          data-testid={`editar-lembrete-canal-${tipo.id}`}
          className={CAMPO}
        >
          <option value="">
            {t("Automático — conversa da reserva ou único canal disponível")}
          </option>
          {tipo.reminder_channel_session_id &&
          !canais.some((c) => c.id === tipo.reminder_channel_session_id) ? (
            <option value={tipo.reminder_channel_session_id}>
              {t("Canal configurado indisponível — escolha outro")}
            </option>
          ) : null}
          {canais.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
        <span>
          {t(
            "O canal escolhido vale para todas as reservas deste tipo, inclusive as criadas manualmente. Se ele não puder enviar, a equipe recebe um aviso; o sistema não troca de número sozinho.",
          )}
        </span>
        {erroCanais ? (
          <span role="alert">
            {t(
              "Não foi possível carregar os canais. A escolha guardada será preservada; tente novamente.",
            )}
          </span>
        ) : null}
      </label>
      <input
        type="hidden"
        name="reminder_steps"
        value={JSON.stringify(passos)}
        disabled={!ligado}
      />
      <ul className="grid gap-3">
        {cartoes.map((c, i) => {
          const min = c.unidade === "dias" ? 1 : c.unidade === "horas" ? 1 : 15;
          const max = c.unidade === "dias" ? 7 : c.unidade === "horas" ? 168 : 10080;
          return (
            <li key={c.id} className="grid gap-3 rounded-xl bg-surface-elevated p-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-22 flex-col gap-1.5 text-[13px] font-medium text-muted-foreground">
                  {t("Quanto antes")}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    disabled={!ligado}
                    value={c.quantidade}
                    onChange={(e) => atualizar(c.id, { quantidade: Number(e.target.value) })}
                    data-testid={
                      i === 0
                        ? `editar-lembrete-minutos-${tipo.id}`
                        : `editar-lembrete-minutos-${tipo.id}-${i}`
                    }
                    className={CAMPO}
                  />
                </label>
                <label className="flex min-w-28 flex-col gap-1.5 text-[13px] font-medium text-muted-foreground">
                  <span className="sr-only">{t("Unidade")}</span>
                  <select
                    disabled={!ligado}
                    value={c.unidade}
                    onChange={(e) => mudarUnidade(c.id, e.target.value as UnidadeDeAntecedencia)}
                    data-testid={
                      i === 0
                        ? `editar-lembrete-unidade-${tipo.id}`
                        : `editar-lembrete-unidade-${tipo.id}-${i}`
                    }
                    className={CAMPO}
                  >
                    <option value="minutos">{t("minutos")}</option>
                    <option value="horas">{t("horas")}</option>
                    <option value="dias">{t("dias")}</option>
                  </select>
                </label>
                <span className="pb-2.5 text-[13px] text-muted-foreground">{t("antes")}</span>
                {ligado && cartoes.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    data-testid={`editar-lembrete-remover-${tipo.id}-${i}`}
                    onClick={() => setCartoes((cs) => cs.filter((x) => x.id !== c.id))}
                  >
                    {t("Remover")}
                  </Button>
                ) : null}
              </div>
              <label className={ROTULO}>
                {t("Mensagem deste lembrete")}
                <textarea
                  rows={3}
                  maxLength={1000}
                  disabled={!ligado}
                  value={c.body}
                  onChange={(e) => atualizar(c.id, { body: e.target.value })}
                  placeholder={t(
                    "Oi {{nome}}! Passando pra lembrar: {{titulo}}, {{dia}} às {{hora}}.",
                  )}
                  data-testid={
                    i === 0
                      ? `editar-lembrete-texto-${tipo.id}`
                      : `editar-lembrete-texto-${tipo.id}-${i}`
                  }
                  className={CAMPO_ALTO}
                />
              </label>
            </li>
          );
        })}
      </ul>
      {ligado && cartoes.length < teto ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          data-testid={`editar-lembrete-adicionar-${tipo.id}`}
          onClick={() => {
            const u = deMinutos(minutosLivres(cartoes.map(minutosDe)));
            setCartoes((cs) => [
              ...cs,
              {
                id: `r${++seq.current}`,
                quantidade: u.quantidade,
                unidade: u.unidade,
                body: "",
              },
            ]);
          }}
        >
          {t("Adicionar lembrete")}
        </Button>
      ) : null}
      <p className="text-xs font-normal text-muted-foreground">
        {t(
          "Deixe a mensagem em branco para o texto padrão. Variáveis: {{nome}}, {{titulo}}, {{dia}}, {{hora}}, {{endereco}}.",
        )}
      </p>
    </div>
  );
}

export function TiposDeAgendamentoClient({
  tiposIniciais,
  canais = [],
  erroCanais = null,
  tituloDaAgenda = null,
  pessoas,
  podeEditar,
  usuarioAtualId,
  podeConfigurarGoogle,
  erroDeLeitura = null,
  clientePelaAgendaLigado,
  podeLigarClientePelaAgenda,
  colegasPodemMexerNaAgendaLigado,
  podeMudarAgendaDosColegas,
  meetAbertoLigado,
  podeMudarMeetAberto,
}: {
  tiposIniciais: TipoRow[];
  canais?: CanalParaLembrete[];
  erroCanais?: string | null;
  tituloDaAgenda?: string | null;
  pessoas: Array<{ id: string; papel: string; nome: string }>;
  podeEditar: boolean;
  usuarioAtualId: string;
  podeConfigurarGoogle: boolean;
  /** Mensagem do banco quando a consulta FALHOU. `null` = a consulta rodou. */
  erroDeLeitura?: string | null;
  /** `organizations.settings.crm.cliente_pela_agenda`, lido pela página. */
  clientePelaAgendaLigado: boolean;
  podeLigarClientePelaAgenda: boolean;
  /** `organizations.settings.colegas_podem_mexer_na_agenda` (migration 0343). */
  colegasPodemMexerNaAgendaLigado: boolean;
  podeMudarAgendaDosColegas: boolean;
  /** `organizations.settings.google_meet_acesso_aberto` (migration 0648, issue #2063). */
  meetAbertoLigado: boolean;
  podeMudarMeetAberto: boolean;
}) {
  const t = useT();
  const router = useRouter();
  // A moeda da organização é a régua do preço padrão digitado aqui (#3367).
  // O leitor de sessão devolve a MESMA coluna que `moedaDaOrganizacao` lê no
  // servidor (`organizations.currency`), e cai no padrão fora do provider —
  // mesma degradação das outras telas de dinheiro.
  const moeda = useMoedaDaOrgAtiva() ?? MOEDA_PADRAO;
  const [criando, setCriando] = React.useState(false);
  const [serviceDraft, setServiceDraft] = React.useState(false);
  /**
   * O RASCUNHO NASCE COM QUEM ESTÁ CRIANDO.
   *
   * O tipo nascia sem dono por padrão DA PRÓPRIA TELA: `VAZIO` trazia
   * `default_owner_user_id: ""`, o POST omitia o campo, a coluna não tem default
   * no banco — e a lista passava a acusar "sem responsável — não aparece para
   * marcar", um estado que a tela mesma fabricou. Foi assim que "Call
   * Estratégica" nasceu inútil na instalação do dono do produto.
   *
   * A migration 0195 não alcança este caso por construção: o trigger dela é
   * `after insert on user_organizations`, guardado ao PRIMEIRO membro ativo. Ele
   * dispara quando entra MEMBRO, nunca quando entra TIPO — e a org do dono já
   * tinha membro havia tempo.
   *
   * O default vive AQUI e não no POST de propósito: forçar o criador na rota
   * transformaria "Definir depois" num controle decorativo, e deixar um tipo sem
   * dono continua sendo escolha legítima de quem opera.
   */
  const [rascunho, setRascunho] = React.useState<Rascunho>(() => ({
    ...VAZIO,
    default_owner_user_id: usuarioAtualId,
  }));
  const [salvando, setSalvando] = React.useState(false);
  const [editandoId, setEditandoId] = React.useState<string | null>(null);
  const [servicoId, setServicoId] = React.useState<string | null>(null);

  async function comErro(acao: () => Promise<unknown>, mensagem: string) {
    setSalvando(true);
    try {
      await acao();
      toast.success(mensagem);
      // `refresh` e não estado local: quem sabe o que ficou gravado é o servidor.
      router.refresh();
      return true;
    } catch (err) {
      showApiError(err);
      return false;
    } finally {
      setSalvando(false);
    }
  }

  // ─── O que está aberto ao lado da lista (base E, Etapa 7) ────────────────
  //
  // A lista fica à esquerda e UMA coisa abre à direita: o tipo novo, o serviço
  // de um tipo ou a edição de um tipo. Os três estados são os mesmos de antes
  // (`criando`, `servicoId`, `editandoId`); o que mudou é que abrir um fecha os
  // outros, porque agora dividem o mesmo lugar. Salvar continua igual.
  const aberto = editandoId ? (tiposIniciais.find((x) => x.id === editandoId) ?? null) : null;
  const emServico = podeEditar && servicoId ? servicoId : null;
  const painelAberto = podeEditar && (criando || emServico !== null || aberto !== null);
  const duasColunas = podeEditar && (tiposIniciais.length > 0 || painelAberto);

  function abrirNovo() {
    setCriando(true);
    setServicoId(null);
    setEditandoId(null);
  }

  function alternarEdicao(id: string) {
    setEditandoId(editandoId === id ? null : id);
    setCriando(false);
    setServicoId(null);
  }

  function abrirServico(tipo: TipoRow) {
    // Tipo ativo (ou que não é serviço) abre e fecha; serviço em rascunho só abre.
    const alterna = tipo.is_active || !tipo.service_enabled;
    setServicoId(alterna && servicoId === tipo.id ? null : tipo.id);
    setCriando(false);
    setEditandoId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function fecharPainel() {
    setCriando(false);
    setServicoId(null);
    setEditandoId(null);
  }

  function painelDoTipo(tipo: TipoRow) {
    return (
      // `key`: os campos usam `defaultValue`; sem remontar, trocar de tipo
      // deixaria na tela os valores do tipo anterior.
      <Card key={tipo.id} className="p-4 sm:p-5" data-testid="tipo-aberto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <PontoDoTipo tipo={tipo} />
            {/* Sem t(): é o nome que quem opera digitou. */}
            <h3 className="ds-titulo-de-cartao min-w-0 break-words text-foreground">{tipo.name}</h3>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => abrirServico(tipo)}>
            {t("Serviço e horários")}
          </Button>
        </div>
        <form
          data-testid={`form-editar-${tipo.id}`}
          className="mt-4 flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const dados = new FormData(e.currentTarget);
            const feito = await comErro(
              () =>
                apiClient.patch("/api/v1/agenda/tipos", {
                  id: tipo.id,
                  name: String(dados.get("name") ?? "").trim(),
                  category: String(dados.get("category") ?? tipo.category),
                  duration_minutes: Number(dados.get("duration_minutes") ?? tipo.duration_minutes),
                  // `|| null`, e NÃO omitir quando vazio.
                  //
                  // A tela oferece `<option value="">{t("Sem responsável")}</option>`
                  // logo abaixo, e omitir o campo fazia essa escolha não
                  // chegar ao servidor: depois de definido, o responsável não
                  // podia mais ser removido. Controle que a tela oferece e o
                  // código ignora é o pior dos dois — pior que não existir,
                  // porque quem clica conclui que salvou.
                  //
                  // `alterarSchema` aceita `nullish()`, então o nulo é
                  // contrato, não contorno. O efeito de limpar é a agenda
                  // daquele tipo parar de oferecer horário e o aviso amarelo
                  // voltar — que é o laço de retorno correto.
                  default_owner_user_id: String(dados.get("default_owner_user_id") ?? "") || null,
                  // Caixa desmarcada não aparece no `FormData` — daí a
                  // comparação, e não um `Boolean(...)` do valor ausente.
                  // Vazio é uma ESCOLHA (voltar a digitar na hora), e
                  // por isso vira `null` em vez de sumir do corpo: omitir
                  // deixaria o preço antigo gravado e a tela mentindo.
                  default_price_cents: (() => {
                    const bruto = String(dados.get("default_price_cents") ?? "").trim();
                    if (bruto === "") return null;
                    // Lido pela régua da moeda da organização (#3367): em
                    // dólar `1,300` é mil e trezentos, e o preço sugerido
                    // que a comanda recebe nasce no mesmo centavo.
                    const cents = parseReaisToCents(bruto, moeda);
                    return cents === null ? null : cents;
                  })(),
                  reminder_enabled: dados.get("reminder_enabled") === "on",
                  // O campo desabilitado também não aparece, e omitir é o
                  // certo: desligar o aviso não pode apagar a lista que
                  // alguém escolheu (ver `LembreteDoCompromisso`).
                  ...(dados.get("reminder_enabled") === "on"
                    ? (() => {
                        const emp = empacotarLembretes(
                          lerPassosDoFormulario(String(dados.get("reminder_steps") ?? "")),
                        );
                        return {
                          ...(dados.has("reminder_channel_session_id")
                            ? {
                                reminder_channel_session_id:
                                  String(dados.get("reminder_channel_session_id") || "") || null,
                              }
                            : {}),
                          reminder_minutes_before: emp.principal,
                          reminder_extra_offsets_minutes: emp.extras,
                          reminder_body: emp.corpoPrincipal,
                          reminder_bodies: emp.corposExtras,
                        };
                      })()
                    : {}),
                }),
              t("Tipo alterado."),
            );
            if (feito) setEditandoId(null);
          }}
        >
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <label className={ROTULO}>
              {t("Nome")}
              <input
                name="name"
                defaultValue={tipo.name}
                data-testid={`editar-nome-${tipo.id}`}
                className={CAMPO}
              />
            </label>
            <label className={ROTULO}>
              {t("Duração")}
              <input
                name="duration_minutes"
                type="number"
                min={5}
                max={1440}
                defaultValue={tipo.duration_minutes}
                data-testid={`editar-duracao-${tipo.id}`}
                className={CAMPO}
              />
            </label>
            <label className={ROTULO}>
              {t("Quem atende")}
              <select
                name="default_owner_user_id"
                defaultValue={tipo.default_owner_user_id ?? ""}
                data-testid={`editar-dono-${tipo.id}`}
                className={CAMPO}
              >
                <option value="">{t("Sem responsável")}</option>
                {pessoas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className={ROTULO}>
              {t("Preço padrão")}
              <input
                name="default_price_cents"
                type="text"
                inputMode="decimal"
                placeholder={t("digite na hora")}
                defaultValue={
                  tipo.default_price_cents === null
                    ? ""
                    : (tipo.default_price_cents / 100).toFixed(2)
                }
                data-testid={`editar-preco-${tipo.id}`}
                className={CAMPO}
              />
              <span className="text-xs font-normal text-muted-foreground">
                {t("Opcional. Vira o valor sugerido na comanda, e pode ser mudado lá.")}
              </span>
            </label>
          </div>
          <LembreteDoCompromisso tipo={tipo} canais={canais} erroCanais={erroCanais} />
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            {tipo.is_active ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`desativar-${tipo.id}`}
                disabled={salvando}
                onClick={() =>
                  void comErro(
                    () => apiClient.delete("/api/v1/agenda/tipos", { id: tipo.id }),
                    t("Tipo desativado."),
                  )
                }
              >
                {t("Desativar")}
              </Button>
            ) : tipo.service_enabled ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`reativar-${tipo.id}`}
                disabled={salvando}
                onClick={() =>
                  void comErro(
                    // Rota PRÓPRIA. Este botão já mandou `is_active` num PATCH
                    // cujo schema não tem esse campo: o Zod descartava a chave,
                    // o corpo chegava vazio e a resposta era 422.
                    () => apiClient.post("/api/v1/agenda/tipos/reativar", { id: tipo.id }),
                    t("Tipo reativado."),
                  )
                }
              >
                {t("Reativar")}
              </Button>
            )}
            <Button type="submit" size="sm" data-testid={`salvar-${tipo.id}`} disabled={salvando}>
              {salvando ? t("Salvando…") : t("Salvar")}
            </Button>
          </div>
        </form>
      </Card>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="tipos-de-agendamento-config">
      {podeEditar ? (
        <NoCabecalho>
          <Button
            data-testid="abrir-novo-tipo"
            aria-label={t("Novo tipo de agendamento")}
            className="max-md:w-11 max-md:px-0"
            onClick={abrirNovo}
          >
            <Plus weight="bold" aria-hidden />
            <span className="max-md:sr-only">{t("Novo tipo")}</span>
          </Button>
        </NoCabecalho>
      ) : null}

      {/* A frase que explica a tela é texto da página, logo abaixo do
          cabeçalho (base E), e não a primeira linha do cartão da lista. */}
      <p
        className={cn(
          "max-w-3xl text-[15px] leading-normal text-muted-foreground lg:text-sm",
          painelAberto && "max-lg:hidden",
        )}
      >
        {t(
          "O que se pode marcar, quanto dura e quem atende. É isto que a tela de marcar e o agente de IA oferecem ao cliente.",
        )}
      </p>

      <div
        className={cn(
          "grid items-start gap-4",
          duasColunas && "lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]",
        )}
      >
        {/* No celular a lista e o que está aberto são telas separadas. */}
        <Card className={cn("min-w-0 overflow-hidden", painelAberto && "max-lg:hidden")}>
          <ul className="flex flex-col" data-testid="lista-de-tipos">
            {/*
              TRÊS ESTADOS, NÃO DOIS. "A consulta falhou" nunca pode ser desenhada
              como "não há nada": foi assim que esta tela disse "nenhum tipo" com
              quatro tipos ativos no banco, enquanto a API recusava criar um deles
              por duplicidade. Quem lê "ainda não existe" vai CRIAR — e leva um erro
              que não explica nada.
            */}
            {erroDeLeitura ? (
              <li
                data-testid="erro-ao-ler-tipos"
                role="alert"
                className="m-3 rounded-xl bg-error-bg p-4 text-sm"
              >
                <p className="flex items-start gap-2 font-medium text-error-fg">
                  <WarningOctagon aria-hidden className="mt-0.5 size-5 shrink-0" />
                  {t("Não consegui carregar os tipos de agendamento.")}
                </p>
                <p className="mt-1 text-foreground">
                  {t(
                    "Isto é uma falha de leitura, não uma lista vazia — pode haver tipos cadastrados que não estão aparecendo. Recarregue a página; se continuar, avise quem cuida da instalação.",
                  )}
                </p>
                <p className="mt-1 font-mono text-xs break-words text-muted-foreground">
                  {erroDeLeitura}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => router.refresh()}
                >
                  {t("Tentar de novo")}
                </Button>
              </li>
            ) : tiposIniciais.length === 0 ? (
              <li data-testid="sem-tipos">
                <EmptyState
                  icon={CalendarBlank}
                  headline={t("Nenhum tipo de agendamento ainda")}
                  subcopy={t("Crie o primeiro para que a Agenda tenha o que oferecer.")}
                  primary={
                    podeEditar
                      ? { label: t("Criar o primeiro tipo"), onClick: abrirNovo }
                      : undefined
                  }
                />
              </li>
            ) : null}
            {tiposIniciais.map((tipo) => {
              const selecionado = podeEditar && (editandoId === tipo.id || servicoId === tipo.id);
              return (
                <li
                  key={tipo.id}
                  data-testid={`tipo-${tipo.id}`}
                  className={cn(
                    "relative flex items-start gap-3 border-t border-border px-4 py-3 first:border-t-0",
                    selecionado && "bg-accent-50",
                    podeEditar && !selecionado && "hover:bg-surface-elevated/60",
                  )}
                >
                  <PontoDoTipo tipo={tipo} className="mt-1.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {/* Sem t(): é o nome que quem opera digitou no campo, não
                          rótulo do sistema — traduzir trocaria "Retorno" por
                          "Seguimiento" (chave existente, de outro contexto). */}
                      <span className="min-w-0 text-[15px] leading-snug font-bold break-words text-foreground lg:text-sm">
                        {tipo.name}
                      </span>
                      {!tipo.is_active && !tipo.service_enabled ? (
                        <Badge variant="neutral" className="whitespace-nowrap capitalize">
                          {t("desativado")}
                        </Badge>
                      ) : null}
                      {!tipo.default_owner_user_id && !tipo.service_enabled ? (
                        // O aviso existe porque o sintoma é MUDO: sem dono, a tela de
                        // marcar simplesmente não mostra horário, sem dizer por quê.
                        // E ele É A PORTA quando há como resolver: abre o tipo, onde
                        // está o seletor de quem atende. Base E: selo âmbar ao lado
                        // do nome, numa palavra, em vez de uma linha sublinhada.
                        //
                        // Mesmo `data-testid` nos dois ramos: ele é contrato de quem
                        // lê a tela.
                        podeEditar ? (
                          <button
                            type="button"
                            data-testid={`sem-dono-${tipo.id}`}
                            title={t("Sem responsável: definir quem atende")}
                            aria-label={t("Sem responsável: definir quem atende")}
                            onClick={() => {
                              setEditandoId(tipo.id);
                              setCriando(false);
                              setServicoId(null);
                            }}
                            className="ds-alvo-44 relative z-10 inline-flex items-center rounded-full bg-warning-bg px-2 py-0.5 text-[12px] font-medium whitespace-nowrap text-warning-fg transition-colors duration-fast hover:bg-warning-bg/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                          >
                            {t("Sem responsável")}
                          </button>
                        ) : (
                          <span
                            data-testid={`sem-dono-${tipo.id}`}
                            title={t("Sem responsável: não aparece para marcar")}
                            className="inline-flex items-center rounded-full bg-warning-bg px-2 py-0.5 text-[12px] font-medium whitespace-nowrap text-warning-fg"
                          >
                            {t("Sem responsável")}
                          </span>
                        )
                      ) : null}
                    </div>
                    {/* Duração e modo em selos cinza, como no desenho. */}
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] leading-snug font-medium text-neutro-fg">
                      <span className="rounded-full bg-neutro-bg px-2 py-0.5 tabular-nums">
                        {tipo.duration_minutes} min
                      </span>
                      <span className="rounded-full bg-neutro-bg px-2 py-0.5">
                        {t(rotuloDe(LOCAIS, tipo.location_kind))}
                      </span>
                      <span className="rounded-full bg-neutro-bg px-2 py-0.5">
                        {t(rotuloDe(CATEGORIAS, tipo.category))}
                      </span>
                    </p>
                    {tipo.service_enabled && (
                      <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                        {tipo.booking_mode === "collective_limited"
                          ? `${t("Coletivo com capacidade")} · ${tipo.service_capacity}`
                          : tipo.booking_mode === "collective_unlimited"
                            ? t("Coletivo sem limite automático")
                            : t("Individual por profissional")}
                      </p>
                    )}
                    {!tipo.is_active && tipo.service_enabled ? (
                      <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                        {t("Rascunho: novas reservas estão desativadas.")}
                      </p>
                    ) : null}
                    {tipo.reminder_enabled ? (
                      // O estado tem de aparecer SEM abrir o formulário: um aviso que
                      // sai sozinho para o telefone do cliente é a última coisa que
                      // pode viver escondida atrás de um clique.
                      <span
                        data-testid={`lembrete-ligado-${tipo.id}`}
                        className="block text-[13px] leading-snug text-muted-foreground tabular-nums"
                      >
                        {t("avisa o cliente")}{" "}
                        {[
                          tipo.reminder_minutes_before,
                          ...(tipo.reminder_extra_offsets_minutes ?? []),
                        ]
                          .sort((a, b) => b - a)
                          .join(", ")}{" "}
                        min {t("antes")}
                        {tipo.reminder_body || Object.keys(tipo.reminder_bodies ?? {}).length > 0
                          ? ` · ${t("texto próprio")}`
                          : ""}
                      </span>
                    ) : null}
                  </div>
                  {podeEditar ? (
                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        aria-label={`${t("Configurar")} ${tipo.name}`}
                        onClick={() => abrirServico(tipo)}
                        className="relative z-10 inline-flex size-11 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-surface-elevated hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:size-9"
                      >
                        <Gear aria-hidden className="size-[18px]" />
                      </button>
                      {/* O `::after` cobre a linha inteira: tocar em qualquer ponto
                          dela abre o tipo. O aviso e a engrenagem ficam por cima. */}
                      <button
                        type="button"
                        data-testid={`editar-${tipo.id}`}
                        aria-label={editandoId === tipo.id ? t("Fechar") : t("Editar")}
                        aria-expanded={editandoId === tipo.id}
                        onClick={() => alternarEdicao(tipo.id)}
                        className="inline-flex size-11 items-center justify-center rounded-full text-neutral-400 after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:size-9"
                      >
                        <CaretRight aria-hidden className="size-4" />
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>

        {duasColunas ? (
          <div className={cn("min-w-0", !painelAberto && "max-lg:hidden")}>
            {painelAberto ? (
              <button
                type="button"
                onClick={fecharPainel}
                className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline lg:hidden"
              >
                <CaretLeft size={14} aria-hidden />
                {t("Voltar para a lista")}
              </button>
            ) : null}
            {criando ? (
              <Card className="p-4 sm:p-5">
                <h3 className="ds-titulo-de-cartao text-foreground">
                  {t("Novo tipo de agendamento")}
                </h3>
                <form
                  data-testid="form-novo-tipo"
                  className="mt-4 grid gap-4 sm:grid-cols-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const feito = await comErro(
                      () =>
                        apiClient.post("/api/v1/agenda/tipos", {
                          name: rascunho.name.trim(),
                          category: rascunho.category,
                          duration_minutes: Number(rascunho.duration_minutes),
                          location_kind: rascunho.location_kind,
                          ...(serviceDraft ? { service_draft: true } : {}),
                          ...(rascunho.default_owner_user_id
                            ? { default_owner_user_id: rascunho.default_owner_user_id }
                            : {}),
                        }),
                      t("Tipo de agendamento criado."),
                    );
                    if (feito) {
                      setCriando(false);
                      setRascunho(VAZIO);
                    }
                  }}
                >
                  <label className={ROTULO}>
                    {t("Nome")}
                    <input
                      data-testid="novo-tipo-nome"
                      required
                      minLength={2}
                      value={rascunho.name}
                      onChange={(e) => setRascunho((r) => ({ ...r, name: e.target.value }))}
                      placeholder={t("Retorno")}
                      className={CAMPO}
                    />
                  </label>
                  <label className={ROTULO}>
                    {t("Categoria")}
                    <select
                      data-testid="novo-tipo-categoria"
                      value={rascunho.category}
                      onChange={(e) => setRascunho((r) => ({ ...r, category: e.target.value }))}
                      className={CAMPO}
                    >
                      {CATEGORIAS.map((c) => (
                        <option key={c.valor} value={c.valor}>
                          {t(c.rotulo)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={ROTULO}>
                    {t("Duração (minutos)")}
                    <input
                      data-testid="novo-tipo-duracao"
                      type="number"
                      min={5}
                      max={1440}
                      value={rascunho.duration_minutes}
                      onChange={(e) =>
                        setRascunho((r) => ({ ...r, duration_minutes: Number(e.target.value) }))
                      }
                      className={CAMPO}
                    />
                  </label>
                  <label className={ROTULO}>
                    {t("Onde acontece")}
                    <select
                      data-testid="novo-tipo-local"
                      value={rascunho.location_kind}
                      onChange={(e) =>
                        setRascunho((r) => ({ ...r, location_kind: e.target.value }))
                      }
                      className={CAMPO}
                    >
                      {LOCAIS.map((l) => (
                        <option key={l.valor} value={l.valor}>
                          {t(l.rotulo)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={cn(ROTULO, "sm:col-span-2")}>
                    {/* ⚠️ SEM RESPONSÁVEL NÃO HÁ AGENDA. `lib/agenda/consulta.ts` exige
                    dono para saber de QUEM é a jornada; sem ele a rota devolve
                    `sem_responsavel` e a tela de marcar não oferece horário nenhum.
                    Era exatamente o estado dos três tipos semeados. */}
                    {t("Quem atende (sem isto, não há horário para oferecer)")}
                    <select
                      data-testid="novo-tipo-dono"
                      value={rascunho.default_owner_user_id}
                      onChange={(e) =>
                        setRascunho((r) => ({ ...r, default_owner_user_id: e.target.value }))
                      }
                      className={CAMPO}
                    >
                      <option value="">{t("Definir depois")}</option>
                      {pessoas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-h-11 items-center gap-2.5 text-[15px] text-foreground sm:col-span-2 lg:min-h-0 lg:text-sm">
                    <input
                      type="checkbox"
                      checked={serviceDraft}
                      onChange={(e) => setServiceDraft(e.target.checked)}
                      className="size-4 shrink-0 rounded-sm border-border accent-accent"
                    />
                    {t("Criar como serviço em rascunho")}
                  </label>
                  {serviceDraft && (
                    <p className="text-[13px] leading-snug text-muted-foreground sm:col-span-2">
                      {t(
                        "Depois de criar, abra Serviço e horários para configurar e ativar. Nenhuma reserva é oferecida antes da ativação.",
                      )}
                    </p>
                  )}
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCriando(false)}
                    >
                      {t("Cancelar")}
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      data-testid="salvar-novo-tipo"
                      disabled={salvando}
                    >
                      {salvando ? t("Criando…") : t("Criar tipo")}
                    </Button>
                  </div>
                </form>
              </Card>
            ) : emServico ? (
              <ConfiguracaoDoServico
                key={emServico}
                typeId={emServico}
                name={tiposIniciais.find((x) => x.id === emServico)?.name ?? ""}
                pessoas={pessoas}
                onClose={() => setServicoId(null)}
                onEditType={() => {
                  setEditandoId(emServico);
                  setServicoId(null);
                }}
              />
            ) : aberto ? (
              painelDoTipo(aberto)
            ) : (
              <Card className="hidden min-h-64 flex-col items-center justify-center gap-2 p-6 text-center lg:flex">
                <CalendarBlank aria-hidden className="size-6 text-muted-foreground" />
                <p className="max-w-xs text-[15px] leading-snug text-muted-foreground lg:text-sm">
                  {t("Escolha um tipo na lista para ver e mudar.")}
                </p>
              </Card>
            )}
          </div>
        ) : null}
      </div>

      {podeConfigurarGoogle && (
        <details className="group rounded-xl bg-surface shadow-sm">
          <summary className={SUMARIO}>
            <span>{t("Contas e calendários Google")}</span>
            <CaretRight aria-hidden className={SETA_DO_SUMARIO} />
          </summary>
          <div className="px-4 pb-4 sm:px-5 sm:pb-5">
            <AgendasConectadas />
          </div>
        </details>
      )}
      <details className="group rounded-xl bg-surface shadow-sm">
        <summary className={SUMARIO}>
          <span>{t("Regras gerais da agenda")}</span>
          <CaretRight aria-hidden className={SETA_DO_SUMARIO} />
        </summary>
        <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
          <TituloDaAgenda tituloInicial={tituloDaAgenda} podeEditar={podeEditar} />
          <PrazosDePresenca podeEditar={podeEditar} />
          <ClientePelaAgenda
            ligadoInicial={clientePelaAgendaLigado}
            podeLigar={podeLigarClientePelaAgenda}
          />
          {/* A opção da issue #978 fica ao lado das outras regras de comportamento
          da agenda: é a mesma pergunta ("como a agenda se comporta nesta
          empresa?"), e separá-la noutra tela esconderia de quem configura que
          ela existe. */}
          <AgendaDosColegas
            ligadoInicial={colegasPodemMexerNaAgendaLigado}
            podeMudar={podeMudarAgendaDosColegas}
          />
          <MeetComAcessoAberto ligadoInicial={meetAbertoLigado} podeMudar={podeMudarMeetAberto} />
          <DiasBloqueados podeEditar={podeEditar} />
        </div>
      </details>
    </div>
  );
}
