"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { ChannelRoutingSettings } from "@/lib/routing/channel-policies";
import { toast } from "sonner";

import type { ChannelDeletionImpact } from "@/app/api/v1/channel-sessions/[id]/route";
import { copyToClipboard } from "@/lib/clipboard";
import { randomId } from "@/lib/random-id";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import {
  channelLabel,
  useChannelSessions,
  type ChannelSession,
} from "@/hooks/channels/useChannelSessions";
import { DEFAULT_CHANNEL_PROVIDER, capabilitiesOf } from "@/lib/channels/capabilities";
import type { ChannelProvider } from "@/lib/channels/capabilities";
import { usePacingKnobs } from "@/hooks/channels/usePacingKnobs";
import { AntiBanSheet } from "./AntiBanSheet";
import { GruposSheet } from "./GruposSheet";
import { PairingOptions } from "./PairingOptions";
import { ChannelAcervo } from "./ChannelAcervo";
import { ChannelHistorico } from "./ChannelHistorico";
import { ChannelAiAccess } from "./ChannelAiAccess";
import { ParaIntegrar } from "./ParaIntegrar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  ArrowsClockwise,
  CheckCircle,
  CircleNotch,
  Pause,
  Phone,
  Play,
  Plus,
  ShieldCheck,
  Trash,
  UsersThree,
  Warning,
} from "@/lib/ui/icons";
import { canalDesativado } from "@/lib/channels/desativado";
import { lerEstadoDoCanal } from "@/lib/channels/estado";
import { fonteDeTemplates } from "@/lib/channels/templates-fonte";
import { useT } from "@/hooks/i18n/useT";
import { AI_GATE_PRE_GO_LIVE } from "@/lib/ai/elegibilidade/pre-go-live";
import { RenomearConexao } from "./RenomearConexao";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { AcoesGerais, contar, enumerar } from "./AcoesGerais";
import { canaisDeNumero, numeroEscolhido, numerosDaAba, type AbaDeNumero } from "./canais-da-lista";
import {
  CabecalhoDoDetalhe,
  LinhaDoDetalhe,
  SecaoDoDetalhe,
  TrilhaDoCanal,
  type PassoDaTrilha,
} from "./PecasDoDetalhe";

// O lote de pausa mudou de arquivo junto com os botões dele; quem importava
// daqui (os testes da issue #2387) continua achando no mesmo lugar.
export { frasesDoLoteDePausa } from "./AcoesGerais";

type Variant = "success" | "warning" | "error" | "neutral";

/**
 * O vocabulário saiu daqui para `lib/channels/estado.ts`, sem mudar uma palavra:
 * esta era a tradução mais completa do produto (cobre os cinco valores do CHECK)
 * e virou a fonte única. O que MUDOU foi o fallback — ele devolvia
 * `{ label: status }`, ou seja, o enum cru na tela no dia em que aparecesse um
 * estado fora da lista.
 */
function statusInfo(
  status: string,
  t: (texto: string) => string,
): { label: string; variant: Variant } {
  const l = lerEstadoDoCanal(status);
  return { label: t(l.rotulo), variant: l.tom };
}

function errMsg(err: unknown, fallback: string, t: (texto: string) => string): string {
  return err instanceof ApiError && err.message ? t(err.message) : t(fallback);
}

/**
 * "Este canal VIVE no serviço de WhatsApp?" — perguntado pelo nome da sessão,
 * que é o que as rotas de sessão de fato param, deslogam e apagam; a tela não
 * precisa conhecer provider nenhum.
 *
 * Duas perguntas da tela se respondem por aqui, e as duas na mesma direção:
 * excluir precisa do serviço no ar (a rota desloga o aparelho antes) e
 * RECONECTAR só existe para quem tem sessão a reiniciar. O canal oficial não tem
 * nenhuma das duas — a rota de reconectar o recusa com 422 —, então oferecer o
 * botão seria prometer uma ação que a API já sabe que não vai fazer.
 *
 * O lado que importa é garantido pelo schema: `channel_sessions_provider_ref_check`
 * exige nome de sessão em toda linha pareada por QR, então nenhuma delas escapa
 * da guarda. O canal oficial nasce sem esse nome (nada no código o grava nele) e
 * é revogado por credencial, sem tocar no transporte. Se algum dia uma linha
 * oficial guardar nome de sessão, o efeito é o botão exigir o serviço à toa:
 * restringe demais, nunca promete de menos.
 */
function dependeDoTransporte(c: ChannelSession): boolean {
  return Boolean(c.waha_session_name);
}

/**
 * "Este número fala pelo canal OFICIAL?" — perguntado pela FONTE das definições
 * do canal, que é o único lugar do repo que diz `oficial` para uma linha de
 * `channel_sessions` sem que a tela precise nomear provider nenhum.
 *
 * ⚠️ `!dependeDoTransporte(c)` responderia outra pergunta — "não tem sessão no
 * transporte" — e a diferença não é acadêmica: um número pareado por QR recém
 * criado, ainda sem nome de sessão, ganharia a etiqueta de oficial. Ali o erro
 * de pecar por excesso só escondia um botão (está escrito acima); aqui ele
 * AFIRMA à pessoa que opera algo falso sobre o número dela.
 */
function ehCanalOficial(c: ChannelSession): boolean {
  return fonteDeTemplates(c.provider) === "oficial";
}

/**
 * O que a moldura de Conexões (base E) pede a esta tela. Sem isto ela se
 * desenha sozinha, como sempre: todos os números, cada um no seu cartão, com as
 * ações gerais e o botão de conectar no topo.
 */
export interface NaMoldura {
  /** A aba aberta: decide quais números este detalhe considera. */
  aba: AbaDeNumero;
  /** O número escolhido na coluna da esquerda. Sem ele, vale o primeiro da aba. */
  canalId: string | null;
  /**
   * O botão "Conectar canal" da moldura pediu um número novo por QR. Cada pedido
   * é um número maior que o anterior; zero é "ninguém pediu".
   */
  pedidoDeConexao?: number;
  onPedidoAtendido?: () => void;
  /** O número novo nasceu: a moldura passa a mostrá-lo. */
  onCriado?: (id: string) => void;
  /**
   * A moldura já desenhou o cabeçalho do número (`CabecalhoDoNumero`), com as
   * abas do canal ao lado: o detalhe começa na trilha.
   */
  semCabecalho?: boolean;
}

/**
 * Onde o canal está no caminho até atender sozinho. Sai de dois fatos que a
 * tela já lia: o estado da conexão e o modo de acesso da IA.
 */
function passosDaTrilha(
  status: string,
  modo: string | undefined,
  t: (texto: string) => string,
): PassoDaTrilha[] {
  const rotulos = [
    t("Conectar"),
    t("Testar com a equipe"),
    t("Liberar ao público"),
    t("Acompanhar"),
  ];
  const conectado = lerEstadoDoCanal(status).utilizavel;
  // Quantos passos já ficaram para trás, e qual é o de agora (`null` = não deu
  // para saber o modo da IA: a trilha mostra só o que é certo).
  let feitos = 0;
  let atual: number | null = 0;
  if (conectado) {
    feitos = 1;
    // Em teste é o passo 2; aberto ao público, o 4. O modo que sobra (liberado
    // só por origem) ainda não é público: fica no passo 3.
    atual = modo === undefined ? null : modo === AI_GATE_PRE_GO_LIVE ? 1 : modo === "open" ? 3 : 2;
    if (atual !== null) feitos = atual;
  }
  return rotulos.map((rotulo, i) => ({
    rotulo,
    estado: i < feitos ? "feito" : i === atual ? "atual" : "falta",
  }));
}

export function ConnectionsClient({
  wahaConfigured,
  moldura,
}: {
  wahaConfigured: boolean;
  moldura?: NaMoldura;
}) {
  const t = useT();
  const qc = useQueryClient();
  const {
    data: sessions,
    isLoading,
    isError,
    schemaOutdated,
  } = useChannelSessions({ refetchInterval: 10_000 });
  const [busyId, setBusyId] = useState<string | null>(null);
  const createKey = useRef<string | null>(null);
  const [connectionDetail, setConnectionDetail] = useState<string | null>(null);
  const routing = useQuery({
    queryKey: ["channel-routing-settings"],
    queryFn: () =>
      apiClient.get<{ data: ChannelRoutingSettings }>("/api/v1/settings/routing/channels"),
  });
  const [creating, setCreating] = useState(false);
  const [qr, setQr] = useState<{ sessionId: string; title: string } | null>(null);
  const [antiBanId, setAntiBanId] = useState<string | null>(null);
  const [gruposId, setGruposId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ChannelSession | null>(null);
  const pacingItems = usePacingKnobs().data?.items ?? [];

  // Rede social, chat do site, e-mail e Instagram têm tela própria e ficam de
  // fora: a regra mora em `canais-da-lista`, a mesma que a ação em lote usa.
  const list = canaisDeNumero(sessions);
  // Na moldura o detalhe é de UM número: o escolhido na coluna da esquerda ou,
  // sem escolha, o primeiro da aba. Fora dela, todos.
  const daAba = moldura ? numerosDaAba(sessions, moldura.aba) : list;
  const escolhido = moldura
    ? numeroEscolhido({ aba: moldura.aba, canal: moldura.canalId }, sessions)
    : null;
  const mostrados = moldura ? (escolhido ? [escolhido] : []) : list;
  // Os avisos de instalação falam do WhatsApp por QR: não cabem no detalhe do
  // canal oficial nem no do parceiro.
  const falaDeQr = !moldura || moldura.aba === "numeros";

  // Mexer nos canais (criar, excluir, reconectar, health check) muda a LISTA de
  // conexões — e a ficha de Proteção de envio (`pacing-knobs`) é indexada por
  // ela. Invalidando só a primeira, a ficha ficava velha: o painel abria sem os
  // dados da conexão recém-criada (ou apontando para a excluída). As duas
  // listas andam juntas.
  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["channel-sessions"] });
    void qc.invalidateQueries({ queryKey: ["pacing-knobs"] });
  }, [qc]);

  const aoCriar = moldura?.onCriado;
  const handleConnectNew = useCallback(async () => {
    setCreating(true);
    setConnectionDetail(null);
    try {
      const res = await apiClient.post<{ data: ChannelSession }>(
        "/api/v1/channel-sessions",
        {},
        { idempotencyKey: (createKey.current ??= randomId()), timeoutMs: 120_000 },
      );
      invalidate();
      createKey.current = null;
      setQr({ sessionId: res.data.id, title: t("Conectar novo WhatsApp") });
      aoCriar?.(res.data.id);
    } catch (err) {
      toast.error(errMsg(err, "Não foi possível iniciar a conexão.", t));
      if (err instanceof ApiError)
        setConnectionDetail(
          JSON.stringify({ code: err.code, request_id: err.requestId, ...err.details }, null, 2),
        );
      invalidate();
    } finally {
      setCreating(false);
    }
  }, [invalidate, t, aoCriar]);

  // O botão "Conectar canal" mora na moldura, e o diálogo do QR mora aqui: a
  // moldura avisa por um contador, e este efeito atende cada pedido uma vez.
  const pedido = moldura?.pedidoDeConexao ?? 0;
  const aoAtender = moldura?.onPedidoAtendido;
  const ultimoPedido = useRef(0);
  useEffect(() => {
    // A moldura zera o contador quando o pedido é atendido. Zerar a marca
    // junto é o que deixa o pedido seguinte, que volta a ser 1, valer.
    if (pedido === 0) {
      ultimoPedido.current = 0;
      return;
    }
    if (pedido === ultimoPedido.current) return;
    ultimoPedido.current = pedido;
    aoAtender?.();
    void handleConnectNew();
  }, [pedido, aoAtender, handleConnectNew]);

  // Reconexão suave: a maioria das quedas é passageira (rede, container
  // reiniciado) e a credencial pareada continua boa, então o número volta sem
  // ninguém pegar o celular. O modo que DESCARTA a credencial custa um
  // reescaneamento e por isso não é oferecido aqui — ele mora em `forcePair`, na
  // tela do QR, que só aparece depois que o modo suave falhou.
  const handleReconnect = useCallback(
    async (c: ChannelSession) => {
      setBusyId(c.id);
      try {
        await apiClient.post(`/api/v1/channel-sessions/${c.id}/reconnect`, {});
        invalidate();
        setQr({ sessionId: c.id, title: `${t("Reconectar")} ${channelLabel(c, t)}` });
      } catch (err) {
        toast.error(errMsg(err, "Não foi possível reconectar.", t));
      } finally {
        setBusyId(null);
      }
    },
    [invalidate, t],
  );

  const forcePair = useCallback(
    async (sessionId: string) => {
      await apiClient.post(`/api/v1/channel-sessions/${sessionId}/reconnect`, { force: true });
      invalidate();
    },
    [invalidate],
  );

  // Pausar = canal desativado pelo operador: a entrega é gravada mas não entra
  // na inbox, não dispara IA e não gera follow-up. Reativar volta tudo sem
  // reimportar nada. Diferente de excluir: o canal continua listado.
  const handleToggleDisabled = useCallback(
    async (c: ChannelSession) => {
      const desligar = !canalDesativado(c.metadata);
      setBusyId(c.id);
      try {
        await apiClient.patch(`/api/v1/channel-sessions/${c.id}/disabled`, { disabled: desligar });
        toast.success(desligar ? t("Canal pausado.") : t("Canal reativado."));
        invalidate();
      } catch (err) {
        toast.error(errMsg(err, "Não foi possível mudar o estado do canal.", t));
      } finally {
        setBusyId(null);
      }
    },
    [invalidate, t],
  );

  const handleDeleted = useCallback(() => {
    setToDelete(null);
    invalidate();
  }, [invalidate]);

  const handleConnected = useCallback(() => {
    toast.success(t("WhatsApp conectado!"));
    setQr(null);
    invalidate();
  }, [invalidate, t]);

  // Enquanto a lista não chega, só o esqueleto: os botões do topo dependem de
  // quantos números há, e aparecer depois empurrava a tela inteira no celular
  // (CLS 0,118 na auditoria do passo 1.3 do pós-virada).
  if (isLoading) {
    return (
      <EsqueletoDeAjuste
        semCabecalho
        blocos={[
          { tipo: "painel", altura: 44 },
          { tipo: "lista", linhas: 3 },
        ]}
      />
    );
  }

  const botaoDeConectar = (
    <Button size="sm" disabled={creating || !wahaConfigured} onClick={handleConnectNew}>
      {creating ? (
        <CircleNotch size={14} className="animate-spin" aria-hidden />
      ) : (
        <Plus size={14} aria-hidden />
      )}
      {t("Conectar novo WhatsApp")}
    </Button>
  );

  const detalheDe = (c: ChannelSession) => (
    <DetalheDoNumero
      canal={c}
      wahaConfigured={wahaConfigured}
      ocupado={busyId === c.id}
      semCabecalho={moldura?.semCabecalho ?? false}
      responsaveis={
        // `routing` pode voltar em outro formato enquanto carrega ou falha: sem
        // a política do número, a frase manda conferir em Atendimento.
        routing.data?.data?.channels?.find((channel) => channel.id === c.id) ?? null
      }
      onRenomeado={() => qc.invalidateQueries({ queryKey: ["channel-sessions"] })}
      onReconectar={() => handleReconnect(c)}
      onProtecao={() => setAntiBanId(c.id)}
      onPausar={() => void handleToggleDisabled(c)}
      onGrupos={() => setGruposId(c.id)}
      onExcluir={() => setToDelete(c)}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Fora da moldura as ações gerais ficam aqui, como sempre ficaram. Na
          moldura elas sobem para a faixa de cima e o botão de conectar vai para
          o cabeçalho da casca. */}
      {!moldura && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {isError
                ? t("Não foi possível carregar seus números.")
                : list.length === 0
                  ? t("Nenhum número conectado ainda.")
                  : `${list.length} ${list.length === 1 ? t("número conectado") : t("números conectados")}.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <AcoesGerais transporteNoAr={wahaConfigured} />
              {botaoDeConectar}
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            {t(
              "Novos canais começam em modo de teste, sem respostas automáticas até você autorizar números ou liberar o público.",
            )}
          </p>
        </>
      )}

      {connectionDetail && (
        <details className="rounded-lg bg-surface-elevated p-3 text-sm">
          <summary>{t("Detalhes para suporte")}</summary>
          <pre className="mt-2 break-words whitespace-pre-wrap">{connectionDetail}</pre>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              if (await copyToClipboard(connectionDetail)) toast.success(t("Copiado!"));
              else toast.error(t("Não foi possível copiar. Selecione e copie manualmente."));
            }}
          >
            {t("Copiar detalhes")}
          </Button>
        </details>
      )}
      {!moldura && (
        <Link
          href="/app/settings/atendimento"
          className="text-sm underline max-md:flex max-md:min-h-11 max-md:items-center"
        >
          {t("Configurar responsáveis por número")}
        </Link>
      )}
      {!wahaConfigured && falaDeQr && (
        // Falta de configuração dita sem jargão (passo 1.5 do pós-virada): o
        // nome das variáveis e o comando ficam recolhidos, para quem instalou.
        <div className="rounded-lg bg-warning-bg p-4 text-sm text-warning-fg">
          <p className="font-medium">
            {t("O WhatsApp por QR ainda não está ligado nesta instalação.")}
          </p>
          <p className="mt-1">
            {t(
              "Até ele ser ligado, não dá para conectar, reconectar nem excluir números por QR. Excluir um número também o desconecta do aparelho, e sem o serviço isso não acontece.",
            )}
          </p>
          <details className="mt-2">
            <summary className="cursor-pointer list-none font-medium [&::-webkit-details-marker]:hidden">
              {t("Detalhes para quem instalou o sistema")} ›
            </summary>
            <p className="mt-1">
              {t("Faltam o endereço e a chave do serviço nas variáveis de ambiente:")}{" "}
              <code>WAHA_API_BASE_URL</code> {t("e")} <code>WAHA_API_KEY</code>.
            </p>
            <p className="mt-1">
              {t("Se tudo roda na mesma máquina, suba o serviço com")}{" "}
              <code>docker compose up -d waha</code>.{" "}
              {t(
                "Se o serviço já está no ar, confira o endereço configurado: subir de novo não resolve um endereço errado.",
              )}
            </p>
          </details>
        </div>
      )}

      {schemaOutdated && falaDeQr && (
        <div className="rounded-lg bg-warning-bg p-4 text-sm text-warning-fg">
          <p className="font-medium">{t("Esta instalação está com o banco atrasado.")}</p>
          <p className="mt-1">
            {t(
              "Falta aplicar a migration que registra canal excluído. Até lá, um número que você excluir continua aparecendo nesta lista.",
            )}
          </p>
        </div>
      )}

      {isError ? (
        // Lista vazia por falha de carregamento renderizava a tela de primeira
        // instalação ("conecte seu primeiro número") para quem já tem número no
        // ar — o convite exato para parear de novo um aparelho que já está
        // conectado. Erro tem que aparecer como erro.
        <Bandeja naMoldura={!!moldura}>
          <Warning size={28} className="text-error-fg" aria-hidden />
          <p className="text-sm text-error-fg">
            {t(
              "Não foi possível carregar seus números — esta lista não está mostrando o que existe.",
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Não conecte um número novo por causa disto: recarregue a página. Se persistir, o servidor do sistema está fora do ar.",
            )}
          </p>
        </Bandeja>
      ) : daAba.length === 0 ? (
        <Bandeja naMoldura={!!moldura}>
          <Phone size={28} className="text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">
            {t("Conecte seu primeiro número de WhatsApp para começar a atender.")}
          </p>
          {/* Na moldura o vazio traz a ação que resolve. Fora dela o botão já
              está no topo, e dois iguais na mesma tela confundem. */}
          {moldura ? botaoDeConectar : null}
        </Bandeja>
      ) : moldura ? (
        mostrados.map((c) => <div key={c.id}>{detalheDe(c)}</div>)
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {mostrados.map((c) => (
            <Card key={c.id} className="p-4">
              {detalheDe(c)}
            </Card>
          ))}
        </div>
      )}

      {/* A nota de quem quer ligar OUTRO sistema ao mesmo número. Vale para o
          canal por QR, e só quando há número. */}
      {falaDeQr && daAba.length > 0 && !isError ? (
        <ParaIntegrar
          naMoldura={!!moldura}
          campos={[]}
          ajuda={
            <div className="space-y-1.5">
              <p>
                {t(
                  "No canal por QR a credencial é interna desta instalação e não serve para fora. Para ligar outro CRM ao mesmo número, conecte-o por uma sessão própria (novo QR).",
                )}
              </p>
              <p>
                {t(
                  "Dois dispositivos vinculados recebem as mesmas mensagens — se os dois tiverem atendimento automático, o cliente pode receber resposta dupla.",
                )}
              </p>
            </div>
          }
          aviso={
            <>
              {t("Não compartilhe esta sessão.")}{" "}
              {t("Crie uma conexão separada por QR no outro sistema.")}
            </>
          }
        />
      ) : null}

      {/* Só monta quando alguém pediu para abrir: assim o AntiBanSheet distingue
          "painel fechado" de "a conexão pedida sumiu da lista" — o segundo caso
          vira estado visível ali dentro, não um painel mudo. */}
      {antiBanId !== null && (
        <AntiBanSheet
          item={pacingItems.find((i) => i.channel_session.id === antiBanId) ?? null}
          canWrite
          onClose={() => setAntiBanId(null)}
        />
      )}

      {/* Sem checagem de papel aqui: quem chega a `ConnectionsClient` já passou
          pelo gate de `/app/connections` (admin+, `app/app/connections/page.tsx`),
          o mesmo motivo por trás do `canWrite` fixo do `AntiBanSheet` acima. A
          rota `groups` também exige `manager+` do lado do servidor. */}
      {gruposId !== null && <GruposSheet channelId={gruposId} onClose={() => setGruposId(null)} />}

      {toDelete && (
        <ExcluirCanalDialog
          canal={toDelete}
          onCancel={() => setToDelete(null)}
          onDeleted={handleDeleted}
        />
      )}

      {qr && (
        <QrDialog
          sessionId={qr.sessionId}
          title={qr.title}
          wahaConfigured={wahaConfigured}
          onClose={() => setQr(null)}
          onConnected={handleConnected}
          onForcePair={forcePair}
        />
      )}
    </div>
  );
}

/** O vazio e o erro: cartão quando a tela se desenha sozinha, miolo solto na moldura. */
function Bandeja({ naMoldura, children }: { naMoldura: boolean; children: ReactNode }) {
  const classe = "flex flex-col items-center gap-3 p-8 text-center";
  return naMoldura ? (
    <div className={classe}>{children}</div>
  ) : (
    <Card className={classe}>{children}</Card>
  );
}

/**
 * O detalhe de UM número (base E): cabeçalho, a trilha de quatro passos, "IA
 * neste número", "Proteção" e a linha de ações no pé. É o cartão de número de
 * antes com outro arranjo: cada ação continua chamando a mesma rota.
 */
/**
 * O cabeçalho de um número: nome, telefone, o selo do estado e a última
 * verificação. Exportado porque nas abas do canal oficial e do parceiro quem o
 * desenha é a moldura, com as abas "Conexão" e "Modelos" ao lado, e ele vale
 * para as duas.
 */
export function CabecalhoDoNumero({
  canal: c,
  children,
}: {
  canal: ChannelSession;
  children?: ReactNode;
}) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const info = statusInfo(c.status, t);
  return (
    <CabecalhoDoDetalhe
      icone="whatsapp"
      titulo={channelLabel(c, t)}
      subtitulo={c.phone_number && c.display_name ? c.phone_number : undefined}
      selos={
        <>
          {ehCanalOficial(c) && (
            <Badge variant="default" className="shrink-0">
              {t("API oficial")}
            </Badge>
          )}
          <Badge variant={info.variant}>{info.label}</Badge>
          {canalDesativado(c.metadata) && <Badge variant="neutral">{t("Pausado")}</Badge>}
        </>
      }
      meta={
        <span>
          {c.last_health_check_at
            ? `${t("Verificado")} ${new Date(c.last_health_check_at).toLocaleString(tagDoIdioma)}`
            : t("Ainda não verificado")}
        </span>
      }
    >
      {children}
    </CabecalhoDoDetalhe>
  );
}

function DetalheDoNumero({
  canal: c,
  wahaConfigured,
  ocupado,
  semCabecalho,
  responsaveis,
  onRenomeado,
  onReconectar,
  onProtecao,
  onPausar,
  onGrupos,
  onExcluir,
}: {
  canal: ChannelSession;
  wahaConfigured: boolean;
  ocupado: boolean;
  semCabecalho: boolean;
  responsaveis: { mode: string } | null;
  onRenomeado: () => void | Promise<unknown>;
  onReconectar: () => void;
  onProtecao: () => void;
  onPausar: () => void;
  onGrupos: () => void;
  onExcluir: () => void;
}) {
  const t = useT();
  const pausado = canalDesativado(c.metadata);
  // A mesma leitura que `ChannelAiAccess` faz, com a mesma chave: as duas
  // dividem a resposta, e a trilha não custa uma ida a mais.
  const acesso = useQuery({
    queryKey: ["channel-ai-access", c.id],
    queryFn: () =>
      apiClient.get<{ data: { mode?: string } }>(`/api/v1/channel-sessions/${c.id}/ai-access`),
  });
  const modo = acesso.data?.data?.mode;
  // Sem o serviço no ar a rota de exclusão falha fechado (503) para
  // quem depende dele: oferecer o botão seria prometer uma ação que
  // não acontece. O canal oficial não passa pelo transporte e continua
  // podendo ser excluído.
  const vivaNoTransporte = dependeDoTransporte(c);
  const podeExcluir = wahaConfigured || !vivaNoTransporte;

  return (
    <div className="flex flex-col gap-5">
      {semCabecalho ? null : <CabecalhoDoNumero canal={c} />}

      <TrilhaDoCanal
        rotulo={t("Passos até o canal atender sozinho")}
        passos={passosDaTrilha(c.status, modo, t)}
      />

      <SecaoDoDetalhe titulo={t("IA neste número")}>
        <ChannelAiAccess channelId={c.id} emLinha />
        <LinhaDoDetalhe
          titulo={t("Responsáveis por este número")}
          descricao={t(
            !responsaveis
              ? "Consulte os responsáveis em Atendimento."
              : responsaveis.mode === "legacy_unconfigured"
                ? "Usa todos os atendentes elegíveis da organização."
                : responsaveis.mode === "restricted_empty"
                  ? "Ninguém configurado — as conversas ficarão na fila."
                  : "Somente as pessoas selecionadas recebem este número.",
          )}
        >
          <Link
            href="/app/settings/atendimento"
            className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline-offset-2 hover:underline lg:min-h-0"
          >
            {t("Configurar responsáveis por número")}
          </Link>
        </LinhaDoDetalhe>
      </SecaoDoDetalhe>

      <SecaoDoDetalhe titulo={t("Proteção")}>
        {/* O teto é o número gravado no canal. O aquecimento pode liberar menos
            no dia, e quem diz quanto é o painel de proteção de envio. */}
        <LinhaDoDetalhe
          titulo={t("Teto diário de envio")}
          descricao={t(
            "O aquecimento pode liberar menos que isso no dia. O ajuste fica no botão de proteção, abaixo.",
          )}
        >
          <span className="text-[15px] font-semibold text-foreground tabular-nums lg:text-sm">
            {c.daily_message_limit}
          </span>
        </LinhaDoDetalhe>
        {vivaNoTransporte && (
          <div className="flex flex-col gap-3 py-3">
            <ChannelAcervo channelId={c.id} />
            <ChannelHistorico channelId={c.id} />
          </div>
        )}
      </SecaoDoDetalhe>

      <div className="flex flex-wrap gap-2">
        <RenomearConexao channelId={c.id} currentName={c.display_name} onSaved={onRenomeado} />
        {/* Some no canal oficial em vez de aparecer desabilitado: não é
            indisponibilidade passageira (como o Excluir sem o serviço no
            ar), é uma ação que não existe para esse canal — e o clique
            ainda abriria o diálogo de QR, que ele nunca vai ter. */}
        {vivaNoTransporte && (
          <Button
            variant="outline"
            size="sm"
            disabled={ocupado || !wahaConfigured}
            onClick={onReconectar}
          >
            {ocupado ? (
              <CircleNotch size={14} className="animate-spin" aria-hidden />
            ) : (
              <ArrowsClockwise size={14} aria-hidden />
            )}
            {t("Reconectar")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onProtecao}>
          <ShieldCheck size={14} aria-hidden />
          {t("Proteção de envio")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={ocupado}
          aria-label={
            pausado
              ? `${t("Retomar")} ${channelLabel(c, t)}`
              : `${t("Pausar")} ${channelLabel(c, t)}`
          }
          onClick={onPausar}
        >
          {ocupado ? (
            <CircleNotch size={14} className="animate-spin" aria-hidden />
          ) : pausado ? (
            <Play size={14} aria-hidden />
          ) : (
            <Pause size={14} aria-hidden />
          )}
          {pausado ? t("Retomar") : t("Pausar")}
        </Button>
        {capabilitiesOf((c.provider ?? DEFAULT_CHANNEL_PROVIDER) as ChannelProvider).groups !==
          "none" && (
          <Button variant="outline" size="sm" onClick={onGrupos}>
            <UsersThree size={14} aria-hidden />
            {t("Grupos")}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={!podeExcluir}
          className="ml-auto text-destructive hover:text-destructive"
          aria-label={
            podeExcluir
              ? `${t("Excluir")} ${channelLabel(c, t)}`
              : `${t("Excluir")} ${channelLabel(c, t)} — ${t("indisponível enquanto o serviço do WhatsApp não estiver ativo")}`
          }
          onClick={onExcluir}
        >
          <Trash size={14} aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/**
 * O que a exclusão faz com o que está pendurado no canal, em frases que o
 * operador reconhece.
 *
 * Exportada para teste porque é a parte que MENTE quando erra: a régua real de
 * apagar-ou-arquivar mora no servidor (`loadDeletionImpact`), e o diálogo só
 * traduz o preflight dela. Contagem zero não vira frase — "0 conversas" ocupa
 * espaço e não informa nada.
 */
export function frasesDoImpacto(
  impact: ChannelDeletionImpact,
  t: (texto: string) => string = (texto) => texto,
): string[] {
  if (impact.outcome === "delete") {
    return [t("Este número não tem conversa, mensagem nem configuração ligada a ele.")];
  }

  const noInbox = enumerar(
    [
      contar(impact.history.conversations, "conversa", "conversas", t),
      contar(impact.history.messages, "mensagem", "mensagens", t),
      // Registro de ligação entra na MESMA frase de "continua no inbox": para
      // quem opera, conversa e chamada são o mesmo histórico com o cliente. A
      // contagem nem existia, e o diálogo mostrava zeros enquanto o histórico
      // de voz sumia por cascade.
      contar(impact.history.voice_calls, "chamada de voz", "chamadas de voz", t),
    ],
    t,
  );
  const semNumero = enumerar(
    [
      contar(impact.history.agent_versions, "versão de agente", "versões de agente", t),
      contar(impact.configuration.ai_routers, "roteador de IA", "roteadores de IA", t),
      contar(
        impact.configuration.channel_knobs,
        "ajuste de proteção de envio",
        "ajustes de proteção de envio",
        t,
      ),
    ],
    t,
  );

  const frases: string[] = [];
  if (noInbox) frases.push(`${t("Continua no inbox:")} ${noInbox}.`);
  if (semNumero) frases.push(`${t("Fica salvo, mas sem número — para de atender:")} ${semNumero}.`);
  // Sobra o caso em que só há registro interno (auditoria de envio): nada a
  // listar, mas o canal continua sendo arquivado, e prometer "não tem nada
  // ligado" seria falso.
  if (frases.length === 0) {
    frases.push(
      t("Este canal tem registros internos, por isso ele é arquivado em vez de apagado."),
    );
  }
  return frases;
}

/**
 * Confirmação de exclusão que só promete o que o servidor vai fazer.
 *
 * O texto anterior era fixo, e texto fixo não descreve dois desfechos: ele
 * narrava o ramo que ARQUIVA ("as conversas continuam no inbox — só o canal é
 * removido") mesmo quando a linha vai ser apagada, e mandava "escanear o QR de
 * novo", que não existe no canal oficial. E calava justamente sobre o que o
 * operador teme perder — roteador de IA, versões de agente, ajuste de envio —,
 * que agora chega no preflight. O desfecho vem da MESMA função que o DELETE usa
 * para decidir, antes do clique.
 */
function ExcluirCanalDialog({
  canal,
  onCancel,
  onDeleted,
}: {
  canal: ChannelSession;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const t = useT();
  const [excluindo, setExcluindo] = useState(false);
  const {
    data: impact,
    isPending,
    isError,
  } = useQuery({
    queryKey: ["channel-deletion-impact", canal.id],
    queryFn: async () => {
      const res = await apiClient.get<{ data: { deletion_impact?: ChannelDeletionImpact } }>(
        `/api/v1/channel-sessions/${canal.id}?impact=1`,
      );
      return res.data.deletion_impact ?? null;
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });

  const excluir = async () => {
    setExcluindo(true);
    try {
      const res = await apiClient.delete<{
        data: { id: string; archived: boolean; impact: ChannelDeletionImpact };
      }>(`/api/v1/channel-sessions/${canal.id}`);
      const conversas = res.data.impact.history.conversations;
      toast.success(
        !res.data.archived
          ? t("Canal excluído.")
          : conversas > 0
            ? `${t("Canal removido.")} ${contar(conversas, "conversa continua", "conversas continuam", t)} ${t("no inbox.")}`
            : t("Canal removido. O que estava ligado a ele continua guardado."),
      );
      onDeleted();
    } catch (err) {
      toast.error(errMsg(err, "Não foi possível excluir o canal.", t));
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !excluindo && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t("Excluir")} {channelLabel(canal, t)}?
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2">
              <p>{t("O número será desconectado do WhatsApp e sai desta lista.")}</p>
              {isPending ? (
                <p>{t("Verificando o que está ligado a este número…")}</p>
              ) : isError || !impact ? (
                <p>
                  {t(
                    "Não foi possível verificar o que está ligado a este número. A exclusão continua possível — quem decide apagar ou arquivar é o servidor, e ele preserva o histórico quando existe.",
                  )}
                </p>
              ) : (
                <ul className="list-disc space-y-1 pl-5">
                  {frasesDoImpacto(impact, t).map((frase) => (
                    <li key={frase}>{frase}</li>
                  ))}
                </ul>
              )}
              <p>{t("Para usar este número de novo, será preciso conectá-lo outra vez.")}</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" disabled={excluindo} onClick={onCancel}>
            {t("Cancelar")}
          </Button>
          {/* Enquanto o preflight não volta, confirmar seria confirmar no escuro:
              o diálogo ainda não sabe o que vai acontecer, então não pode pedir
              a decisão. */}
          <Button variant="destructive" disabled={excluindo || isPending} onClick={excluir}>
            {excluindo ? (
              <CircleNotch size={14} className="animate-spin" aria-hidden />
            ) : (
              <Trash size={14} aria-hidden />
            )}
            {t("Excluir")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function QrDialog({
  sessionId,
  title,
  wahaConfigured,
  onClose,
  onConnected,
  onForcePair,
}: {
  sessionId: string;
  title: string;
  wahaConfigured: boolean;
  onClose: () => void;
  onConnected: () => void;
  onForcePair: (sessionId: string) => Promise<void>;
}) {
  const t = useT();
  const [status, setStatus] = useState<string>("STARTING");
  const [tick, setTick] = useState(0);
  const [pairing, setPairing] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    if (!wahaConfigured) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await apiClient.get<{ data: { status: string } }>(
          `/api/v1/channel-sessions/${sessionId}`,
        );
        if (cancelled) return;
        const s = res.data.status;
        setStatus(s);
        if (s === "WORKING" && !done.current) {
          done.current = true;
          onConnected();
        }
      } catch {
        // erro transitório de rede — o próximo tick tenta de novo
      }
    };
    void poll();
    const iv = setInterval(() => {
      // ABA OCULTA NÃO PERGUNTA (refs #2821, a convenção da casa): o pareamento
      // é uma tela de espera — com a aba escondida ninguém está escaneando QR
      // nenhum, e cada tick de 3 s custa uma consulta ao transporte. A guarda é
      // a mesma do refetch de segurança (hooks/realtime/useRefetchDeSeguranca.ts):
      // quem volta para a aba vê o estado no tick seguinte, em no máximo 3 s.
      if (document.visibilityState !== "visible") return;
      void poll();
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [sessionId, wahaConfigured, onConnected]);

  // O QR do WhatsApp EXPIRA — medido no WAHA, a imagem muda a cada ~20s. Carregar
  // uma vez só (o que esta tela fazia) deixava um código morto na tela: quem
  // demorasse a pegar o celular escaneava algo que o WhatsApp já tinha
  // invalidado. Recarregamos a cada 15s enquanto estivermos em SCAN_QR_CODE,
  // com folga sobre a expiração.
  // A primeira imagem não precisa de tick novo: o <img> só é montado quando o
  // status vira SCAN_QR_CODE, e essa montagem já busca o QR do momento. O
  // intervalo cuida só das renovações seguintes.
  useEffect(() => {
    if (status !== "SCAN_QR_CODE") return;
    const iv = setInterval(() => setTick((v) => v + 1), 15_000);
    return () => clearInterval(iv);
  }, [status]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t("Escolha QR Code ou código de pareamento e confirme no WhatsApp do celular.")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-[16rem] flex-col items-center justify-center gap-3 py-2">
          {status === "SCAN_QR_CODE" ? (
            <PairingOptions
              key={sessionId}
              sessionId={sessionId}
              qr={
                // Sem `key={tick}`: trocar só o src reaproveita o mesmo <img>, e o
                // browser segura o frame anterior até decodificar o novo. Remontar o
                // elemento a cada refresh é o que causaria o flash branco.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/v1/channel-sessions/${sessionId}/qr?t=${tick}`}
                  alt={t("QR Code para conectar WhatsApp")}
                  className="h-64 w-64 rounded-md border bg-white p-2"
                />
              }
            />
          ) : status === "WORKING" ? (
            <div className="flex flex-col items-center gap-2 text-sm font-medium text-success-fg">
              <CheckCircle size={28} weight="fill" aria-hidden />
              {t("Conectado!")}
            </div>
          ) : status === "FAILED" || status === "STOPPED" ? (
            // Chegar aqui quase sempre significa credencial revogada: o número
            // foi desvinculado pelo celular e o engine não tem como voltar
            // sozinho. Antes esta tela era um beco sem saída ("tente
            // Reconectar" levava de volta ao mesmo FAILED); agora ela oferece a
            // única ação que de fato resolve.
            <div className="flex flex-col items-center gap-3 text-center">
              <p className="text-sm text-error-fg">
                {t(
                  "Este número foi desvinculado do WhatsApp. Para usá-lo de novo é preciso parear outra vez.",
                )}
              </p>
              <Button
                size="sm"
                disabled={pairing}
                onClick={async () => {
                  setPairing(true);
                  try {
                    await onForcePair(sessionId);
                    setStatus("STARTING");
                  } catch (err) {
                    toast.error(errMsg(err, "Não foi possível gerar um novo QR.", t));
                  } finally {
                    setPairing(false);
                  }
                }}
              >
                {pairing ? (
                  <CircleNotch size={14} className="animate-spin" aria-hidden />
                ) : (
                  <ArrowsClockwise size={14} aria-hidden />
                )}
                {t("Gerar novo QR")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
              <CircleNotch size={28} className="animate-spin" aria-hidden />
              {t("Preparando o código…")}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
