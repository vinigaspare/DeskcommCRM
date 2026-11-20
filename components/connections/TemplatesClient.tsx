"use client";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DialogoDeApagarModelo, type AlvoDoApagamento } from "./DialogoDeApagarModelo";
import {
  FormularioDaDefinicao,
  type CorpoDoModelo,
  type ModeloEmEdicao,
} from "./FormularioDaDefinicao";
import {
  useSaveTemplateValues,
  useSyncTemplates,
  useTemplates,
  type TemplatePreview,
  type TemplateSlotView,
  type TemplateView,
} from "@/hooks/channels/useTemplates";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { ArrowsClockwise, PencilSimple, Plus, Trash } from "@/lib/ui/icons";

/** Só APPROVED pode ser disparado — o resto é informação, não opção. */
function statusTone(status: string): "success" | "warning" | "error" | "neutral" {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED" || status === "DISABLED") return "error";
  if (status === "PENDING") return "warning";
  return "neutral";
}

/**
 * A situação do modelo em português. A plataforma tem mais estados que estes
 * quatro; o que não está na tabela aparece como veio, porque inventar uma
 * tradução para um estado que ninguém mediu seria pior que mostrar o original.
 */
const SITUACAO: Record<string, string> = {
  APPROVED: "Aprovado",
  PENDING: "Em análise",
  REJECTED: "Recusado",
  DISABLED: "Desativado",
};

/**
 * O preview é a peça central desta tela. A Meta **não devolve** valores de exemplo
 * (`example` vem null nos templates reais), então o único jeito de o operador saber
 * o que preencher é ver o texto ao redor do parâmetro.
 *
 * O texto aparece INTEIRO e uma vez só, com todos os `{{n}}` marcados. A versão
 * anterior repetia o corpo a cada slot — cada linha destacava o seu e deixava o
 * vizinho cru, o que é tecnicamente correto e ilegível.
 */
function Preview({ preview }: { preview: TemplatePreview }) {
  const t = useT();
  const partes = preview.text.split(/(\{\{\w+\}\})/g);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[13px] font-semibold text-muted-foreground">{t(preview.onde)}</span>
      <p className="text-sm leading-relaxed whitespace-pre-wrap">
        {partes.map((parte, i) =>
          /^\{\{\w+\}\}$/.test(parte) ? (
            <span
              key={i}
              className="rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-xs font-medium text-primary ring-1 ring-primary/20"
            >
              {parte.slice(2, -2)}
            </span>
          ) : (
            <span key={i} className="text-muted-foreground">
              {parte}
            </span>
          ),
        )}
      </p>
    </div>
  );
}

function ehMidia(s: TemplateSlotView): boolean {
  return s.expects === "image" || s.expects === "video" || s.expects === "document";
}

/**
 * O link da mídia do cabeçalho, salvo NO MODELO e não no disparo.
 *
 * A plataforma exige o link em todo envio de modelo com cabeçalho de mídia — o
 * arquivo enviado na aprovação é só amostra. Até aqui a única porta para salvar
 * era o painel da janela fechada, que só grava DEPOIS de um envio: para deixar o
 * modelo pronto, o operador tinha de disparar para um cliente. Aqui ele salva
 * sem enviar nada, na mesma tela em que sincroniza. Campo vazio esquece o link.
 */
function LinkDaMidia({ tpl, slot }: { tpl: TemplateView; slot: TemplateSlotView }) {
  const t = useT();
  const salvar = useSaveTemplateValues();
  const salvo = tpl.savedValues[slot.valueKey] ?? "";
  const [valor, setValor] = useState(salvo);
  const limpo = valor.trim();
  // A plataforma só baixa `https://` com host; a rota recusa o resto com um
  // código (`link_invalido`) que chegaria cru ao aviso. Dizer antes, no campo.
  const linkInvalido = limpo !== "" && !/^https:\/\/[^\s/]+/i.test(limpo);
  const id = `link:${tpl.name}:${tpl.language}:${slot.valueKey}`;

  async function gravar() {
    await salvar.mutateAsync({
      name: tpl.name,
      language: tpl.language,
      values: { [slot.valueKey]: limpo },
    });
    toast.success(limpo ? t("Link salvo no modelo.") : t("Link removido do modelo."));
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted-foreground">
        {t(slot.onde)} · {slot.expects}
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="url"
          inputMode="url"
          placeholder="https://"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          disabled={salvar.isPending}
          data-testid="template-link-midia"
        />
        <Button
          variant="outline"
          onClick={gravar}
          disabled={limpo === salvo || linkInvalido || salvar.isPending}
          data-testid="btn-salvar-link"
        >
          {salvar.isPending
            ? t("Salvando…")
            : !limpo && salvo
              ? t("Remover link")
              : t("Salvar link")}
        </Button>
      </div>
      {linkInvalido ? (
        <span className="text-xs text-destructive" role="status">
          {t("Use um link público que comece com https://")}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">
          {salvo
            ? t("Link salvo: o painel do modelo na conversa já vem preenchido com ele.")
            : t(
                "Link público (https) do arquivo. Salvo aqui, o painel do modelo na conversa já vem preenchido.",
              )}
        </span>
      )}
    </div>
  );
}

export function TemplatesClient({
  aoConectar,
}: {
  /**
   * Leva à aba Conexão deste mesmo canal. Com ele, o vazio "não conectado"
   * oferece o botão em vez de mandar a pessoa procurar a linha em que ela já
   * está. Sem ele (montado fora da moldura), fica só a frase.
   */
  aoConectar?: () => void;
} = {}) {
  const t = useT();
  const { data, isPending } = useTemplates();
  const sync = useSyncTemplates();
  const qc = useQueryClient();

  // ─── Criar, editar e apagar pela TELA (#3635) ─────────────────────────────
  //
  // Antes daqui, quem opera o canal oficial direto criava o modelo no Gerenciador
  // do WhatsApp, esperava a aprovação e voltava para "Sincronizar". O formulário
  // e o diálogo de apagar são os MESMOS da tela do parceiro: a API é a mesma
  // (`/{waba}/message_templates`), o que muda é a credencial, e isso é do
  // servidor — esta tela só manda `acao`.
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<ModeloEmEdicao | null>(null);
  const [apagando, setApagando] = useState<AlvoDoApagamento | null>(null);
  const formulario = useRef<HTMLDivElement>(null);

  const waba = data?.data.waba ?? null;
  const templates = data?.data.templates ?? null;

  // Base E: a lista é uma tabela e a prévia fica ao lado, para UM modelo. Sem
  // escolha, vale o primeiro: a prévia nunca abre vazia.
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const chaveDe = (tpl: TemplateView) => `${tpl.name}:${tpl.language}`;
  const naPrevia = templates?.find((tpl) => chaveDe(tpl) === escolhido) ?? templates?.[0] ?? null;

  /** As duas listas que leem o espelho: o seletor do inbox e o construtor de fluxo. */
  function invalidarEspelho() {
    qc.invalidateQueries({ queryKey: ["channel-templates"] });
    qc.invalidateQueries({ queryKey: ["templates-da-conversa"] });
    qc.invalidateQueries({ queryKey: ["followup-modelos-aprovados"] });
  }

  const gestao = useMutation({
    mutationFn: (corpo: CorpoDoModelo) =>
      apiClient.post<{ data: Record<string, number> }>("/api/v1/channels/templates", corpo),
    onSuccess: (_r, corpo) => {
      invalidarEspelho();
      toast.success(
        corpo.acao === "editar"
          ? t("Modelo atualizado e enviado para revisão.")
          : t("Modelo criado e enviado para revisão."),
      );
      setCriando(false);
      setEditando(null);
    },
    // A mensagem da ROTA chega ao operador: é ela que distingue "sem permissão
    // na conta" de "nome inválido" de "não deu".
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? t(e.message) : t("Não consegui falar com a plataforma.")),
  });

  const apagar = useMutation({
    mutationFn: (v: { alvo: AlvoDoApagamento; confirmado: boolean }) =>
      apiClient.post<{ data: Record<string, number> }>("/api/v1/channels/templates", {
        acao: "apagar",
        name: v.alvo.name,
        language: v.alvo.language,
        confirmado: v.confirmado,
      }),
    onSuccess: () => {
      invalidarEspelho();
      toast.success(t("Modelo apagado."));
      setApagando(null);
    },
    onError: (e: unknown, v) => {
      // Modelo em uso: a rota devolve ONDE (follow-up, agente) e a caixa
      // continua aberta com a lista à vista.
      if (e instanceof ApiError && e.code === "template_in_use") {
        const usos = Array.isArray(e.details?.usos) ? (e.details.usos as string[]) : [];
        setApagando({ ...v.alvo, usos });
        return;
      }
      toast.error(e instanceof Error ? t(e.message) : t("Não consegui falar com a plataforma."));
    },
  });

  const abrirEdicao = (tpl: TemplateView) => {
    setEditando({
      name: tpl.name,
      language: tpl.language,
      category: tpl.category,
      components: tpl.components ?? [],
    });
    setCriando(true);
    requestAnimationFrame(() =>
      formulario.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  async function sincronizar() {
    const res = await sync.mutateAsync();
    const { inserted, updated, disabled } = res.data;
    toast.success(
      `${t("Sincronizado:")} ${inserted} ${t("novo(s),")} ${updated} ${t("atualizado(s),")} ${disabled} ${t("desativado(s).")}`,
    );
  }

  if (isPending || templates === null) {
    return <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>;
  }

  // Estado vazio que ENSINA — distinguir "canal não conectado" de "conectado sem
  // template" é a diferença entre o operador saber o próximo passo ou não.
  if (!waba) {
    return (
      <div className="py-2">
        <h3 className="ds-titulo-de-cartao">{t("Canal oficial não conectado")}</h3>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          {aoConectar
            ? t(
                "Os modelos vivem na sua conta do WhatsApp Business (Meta), e esta tela é um espelho deles. Conecte o canal na aba Conexão para começar a sincronizar.",
              )
            : t(
                "Os modelos vivem na sua conta do WhatsApp Business (Meta), e esta tela é um espelho deles. Conecte o canal oficial em Conexões, na linha API Oficial (Meta), para começar a sincronizar.",
              )}
        </p>
        {aoConectar ? (
          <Button variant="secondary" className="mt-4" onClick={aoConectar}>
            {t("Conectar o canal oficial")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="templates-root">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="min-w-0 text-sm break-words text-muted-foreground">
          {t("Espelho da conta")} <span className="font-mono text-xs">{waba}</span> ·{" "}
          {templates.length} {t("template(s)")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={sincronizar}
            disabled={sync.isPending}
            data-testid="btn-sync"
          >
            <ArrowsClockwise aria-hidden className={sync.isPending ? "animate-spin" : undefined} />
            {sync.isPending ? t("Sincronizando…") : t("Sincronizar com a Meta")}
          </Button>
          <Button
            onClick={() => {
              setEditando(null);
              setCriando((v) => !v);
            }}
            data-testid="btn-criar-modelo"
          >
            {criando ? null : <Plus aria-hidden />}
            {criando ? t("Cancelar") : t("Criar modelo")}
          </Button>
        </div>
      </div>

      {criando && (
        <div ref={formulario}>
          <FormularioDaDefinicao
            // A `key` remonta o formulário ao trocar de alvo: nascer do modelo
            // escolhido, e não carregar o texto do anterior.
            key={editando ? `${editando.name}:${editando.language}` : "novo"}
            editando={editando}
            salvando={gestao.isPending}
            // A imagem do cabeçalho é guardada no NOSSO storage — a rota é a
            // mesma para qualquer canal, com o caminho desta fonte.
            rotaDeMidia="/api/v1/channels/templates/media"
            onEnviar={(corpo) => gestao.mutate(corpo)}
          />
        </div>
      )}

      {templates.length === 0 ? (
        <div className="py-2">
          <h3 className="ds-titulo-de-cartao">{t("Nenhum template ainda")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Crie o modelo aqui mesmo em")} <strong>{t("Criar modelo")}</strong>.{" "}
            {t("Só templates aprovados podem ser enviados fora da janela de 24 horas.")}
          </p>
        </div>
      ) : (
        // A prévia só vai para o lado em tela bem larga: dentro do cartão da
        // moldura a tabela precisa da largura, e embaixo ela não espreme nada.
        <div className="grid min-w-0 gap-5 2xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] 2xl:items-start">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Modelo")}</TableHead>
                <TableHead className="max-md:hidden">{t("Categoria")}</TableHead>
                <TableHead className="max-md:hidden">{t("Idioma")}</TableHead>
                <TableHead>{t("Situação")}</TableHead>
                <TableHead>
                  <span className="sr-only">{t("Ações")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((tpl) => {
                const aberto = naPrevia !== null && chaveDe(naPrevia) === chaveDe(tpl);
                return (
                  <TableRow
                    key={chaveDe(tpl)}
                    data-testid="template-card"
                    data-state={aberto ? "selected" : undefined}
                  >
                    <TableCell>
                      {/* O nome é o botão que escolhe a prévia: a linha inteira
                          não pode ser, porque tem Editar e Apagar dentro. */}
                      <button
                        type="button"
                        aria-pressed={aberto}
                        onClick={() => setEscolhido(chaveDe(tpl))}
                        className="flex min-h-11 flex-col items-start justify-center rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-0"
                      >
                        <span className="font-semibold break-all text-foreground">{tpl.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {tpl.slots.length === 0
                            ? t("sem parâmetros")
                            : `${tpl.slots.length} ${t("parâmetro(s)")}`}
                        </span>
                      </button>
                    </TableCell>
                    {/* No celular a tabela fica com o nome, a situação e as
                        ações; categoria e idioma voltam a partir de `md`. */}
                    <TableCell className="text-muted-foreground max-md:hidden">
                      {tpl.category ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground max-md:hidden">
                      {tpl.language}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusTone(tpl.status)}>
                        {SITUACAO[tpl.status] ? t(SITUACAO[tpl.status] as string) : tpl.status}
                      </Badge>
                      {tpl.rejectedReason ? (
                        <p className="mt-1 max-w-56 text-xs text-destructive">
                          {t("Recusado:")} {tpl.rejectedReason}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {/* Editar e apagar pela TELA: era o que faltava para o canal
                          oficial direto. A categoria viaja junto porque é ela que o
                          formulário mostra travada. Só no modelo DESTA conexão: o do
                          parceiro também está no espelho, e a rota oficial o recusa. */}
                      {tpl.daConexao ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => abrirEdicao(tpl)}>
                            <PencilSimple size={14} aria-hidden />
                            {t("Editar")}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() =>
                              setApagando({ name: tpl.name, language: tpl.language, usos: null })
                            }
                          >
                            <Trash size={14} aria-hidden />
                            {t("Apagar")}
                          </Button>
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {naPrevia ? (
            <aside
              aria-label={t("Prévia")}
              data-testid="template-previa"
              className="flex min-w-0 flex-col gap-3 rounded-lg bg-surface-elevated/60 p-4"
            >
              <h3 className="ds-titulo-de-cartao">{t("Prévia")}</h3>
              <p className="text-sm font-semibold break-all text-foreground">{naPrevia.name}</p>
              {naPrevia.previews.length > 0 || naPrevia.slots.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {naPrevia.previews.map((p, i) => (
                    <Preview key={`${p.onde}:${i}`} preview={p} />
                  ))}
                  {/* Slots SEM texto ao redor: header de mídia. É justamente o
                      parâmetro que contar `{{n}}` não enxerga. */}
                  {naPrevia.slots
                    .filter((slot) => slot.expects !== "text")
                    .map((slot, i) =>
                      ehMidia(slot) ? (
                        // `salvo` na chave: o campo nasce do link salvo e não o
                        // acompanha depois. Se o link mudar por outra porta (o
                        // painel da conversa), o refetch remonta o campo em vez
                        // de deixar o valor velho pronto para ser gravado de volta.
                        <LinkDaMidia
                          key={`m:${chaveDe(naPrevia)}:${slot.valueKey}:${naPrevia.savedValues[slot.valueKey] ?? ""}`}
                          tpl={naPrevia}
                          slot={slot}
                        />
                      ) : (
                        <div key={`m:${slot.onde}:${i}`} className="flex flex-col gap-0.5">
                          <span className="text-[13px] font-semibold text-muted-foreground">
                            {t(slot.onde)} · {slot.expects}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {t("arquivo de")} {slot.expects} {t("enviado no disparo")}
                          </span>
                        </div>
                      ),
                    )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t("sem parâmetros")}</p>
              )}
            </aside>
          ) : null}
        </div>
      )}

      <DialogoDeApagarModelo
        alvo={apagando}
        apagando={apagar.isPending}
        onCancelar={() => setApagando(null)}
        onConfirmar={(confirmado) => apagando && apagar.mutate({ alvo: apagando, confirmado })}
      />
    </div>
  );
}
