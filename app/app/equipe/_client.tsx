"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useUser } from "@/hooks/auth/AuthProvider";
import {
  buscarMensagensAnteriores,
  useAcoesDoChat,
  useCanaisDoChat,
  useFioDaMensagem,
  useMensagensDoCanal,
} from "@/hooks/chat-da-equipe/useChatDaEquipe";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useAttendants } from "@/hooks/team/useAttendants";
import {
  normalizarNomeDoCanal,
  outraPessoa,
  podeApagar,
  podeEditar,
  type MensagemComFio,
  type MensagemDoChat as Mensagem,
} from "@/lib/chat-da-equipe/regras";
import { rotuloDoAtendente } from "@/lib/users/rotulo-do-atendente";
import { Archive, CaretLeft, ChatCircle, ChatsCircle, Plus, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { CampoDaMensagem } from "./_campo";
import { ListaDoChat } from "./_lista";
import { MensagemDoChat } from "./_mensagem";
import { presencaDe } from "./_regras";

/** Quantas fotos o cabeçalho do canal empilha antes de resumir em "+N". */
const FOTOS_NO_CABECALHO = 3;

/**
 * O painel da conversa e o do fio. No computador é um cartão branco. No celular
 * não tem caixa: o cabeçalho é uma pílula de vidro, cada mensagem é um cartão e
 * a caixa de escrever é uma pílula, tudo sobre o fundo cinza.
 */
const PAINEL =
  "min-h-0 min-w-0 flex-1 flex-col max-md:gap-3 md:overflow-hidden md:rounded-xl md:bg-surface md:shadow-sm";
const CABECA =
  "relative isolate flex min-h-16 shrink-0 items-center gap-2 px-2 py-2 md:gap-3 md:border-b md:border-border md:px-5 md:py-3";
/** No celular a rolagem vai até a borda da tela, senão ela corta a sombra dos cartões. */
const ROLAGEM =
  "min-h-0 flex-1 overflow-y-auto max-md:-mx-4 max-md:space-y-3 max-md:px-4 max-md:pb-1";
const CENTRO =
  "flex flex-1 items-center justify-center p-6 text-[15px] text-muted-foreground lg:text-sm";

/** O vidro da pílula do cabeçalho, só no celular. Fica atrás do conteúdo. */
function VidroDoCabecalho() {
  return (
    <span
      aria-hidden
      className="ds-vidro pointer-events-none absolute inset-0 -z-10 rounded-full [--vidro-sombra:var(--shadow-sm)] md:hidden"
    />
  );
}

/** Linhas no formato das mensagens enquanto a conversa não chega. */
function EsqueletoDeMensagens() {
  return (
    <div aria-busy className="max-md:space-y-3">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="flex items-start gap-3 max-md:rounded-xl max-md:bg-surface max-md:p-4 max-md:shadow-sm md:px-5 md:py-3.5"
        >
          <span className="ds-esqueleto h-10 w-10 shrink-0 rounded-full" />
          <span className="flex-1 space-y-2 pt-1">
            <span className="ds-esqueleto block h-3 w-1/4 rounded-full" />
            <span className="ds-esqueleto block h-3 w-3/5 rounded-full" />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Nautilus: a tela do chat da equipe, no desenho da base E.
 *
 * No computador, dois cartões lado a lado sobre o fundo cinza: a lista (canais e
 * mensagens diretas) e a conversa aberta. O fio aberto é um terceiro cartão em
 * tela bem larga; abaixo disso ele toma o lugar da conversa. No celular, uma
 * coisa por vez. O canal e o fio abertos moram no endereço (`?canal=&fio=`), que
 * é o mesmo link que o aviso de menção abre. A conversa direta é um canal de
 * duas pessoas: abre pela lista de colegas, com a foto.
 *
 * O título da tela e as abas são da casca; o botão "Novo canal" sobe para o
 * cabeçalho dela por `NoCabecalho`.
 */
export function ChatDaEquipeClient() {
  const t = useT();
  const eu = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const canalNaUrl = params.get("canal");
  const fioId = params.get("fio");

  const [verArquivados, setVerArquivados] = useState(false);
  const [criando, setCriando] = useState(false);
  const lista = useCanaisDoChat(verArquivados);
  const todos = lista.data?.canais ?? [];
  const canais = todos.filter((c) => c.tipo !== "direta");
  const diretas = todos.filter((c) => c.tipo === "direta");
  const arquivados = lista.data?.arquivados ?? [];
  const canalId = canalNaUrl ?? todos.find((c) => c.tipo !== "direta")?.id ?? null;
  const canalDaLista =
    todos.find((c) => c.id === canalId) ?? arquivados.find((c) => c.id === canalId) ?? null;

  // Os colegas, com nome e foto: a lista das diretas e a foto de cada mensagem.
  const membros = useAssignableMembers(true);
  const pessoas = new Map(
    (membros.data ?? []).map((m) => [m.user_id, { nome: m.full_name, foto: m.avatar_url ?? null }]),
  );
  const colegas = (membros.data ?? [])
    .filter((m) => m.user_id !== eu.id)
    .toSorted((a, b) =>
      rotuloDoAtendente(a.full_name, t).localeCompare(rotuloDoAtendente(b.full_name, t)),
    );
  // Quem está com o app aberto agora: a mesma lista do pé do menu.
  const equipe = useAttendants().data?.data;

  const pagina = useMensagensDoCanal(canalId);
  const canal = pagina.data?.canal ?? canalDaLista;
  const arquivado = !!canal?.arquivado_em;
  const fio = useFioDaMensagem(fioId);
  const {
    criarCanal,
    arquivarCanal,
    abrirDireta,
    enviar,
    enviarComAnexos,
    editar,
    apagar,
    marcarLido,
  } = useAcoesDoChat();
  const direta = canal?.tipo === "direta";
  const com = canal ? outraPessoa(canal, eu.id) : null;
  const nomeDeCom = com ? rotuloDoAtendente(pessoas.get(com)?.nome ?? null, t) : "";
  const titulo = direta ? nomeDeCom : canal ? `# ${canal.nome}` : "";
  const presencaDeCom = com ? presencaDe(com, equipe) : null;

  // O canal da equipe é de todo mundo que atende: quem está nele é a equipe.
  const noCanal = membros.data ?? [];
  const fotosNoCabecalho = noCanal.slice(0, FOTOS_NO_CABECALHO);
  const restoNoCabecalho = noCanal.length - fotosNoCabecalho.length;
  const rotuloDePessoas =
    noCanal.length === 0
      ? ""
      : noCanal.length === 1
        ? t("1 pessoa")
        : `${noCanal.length} ${t("pessoas")}`;

  function conversarCom(userId: string) {
    const ja = diretas.find((d) => d.com === userId);
    if (ja) return irPara(ja.id, null);
    abrirDireta.mutate(userId, { onSuccess: (nova) => irPara(nova.id, null) });
  }

  function irPara(novoCanal: string | null, novoFio: string | null) {
    const q = new URLSearchParams();
    if (novoCanal) q.set("canal", novoCanal);
    if (novoFio) q.set("fio", novoFio);
    const s = q.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }

  // Páginas mais antigas, pedidas pelo botão, ficam guardadas por canal.
  const [anteriores, setAnteriores] = useState<{
    canalId: string;
    mensagens: MensagemComFio[];
    temMais: boolean;
  }>({
    canalId: "",
    mensagens: [],
    temMais: true,
  });
  const antigasDoCanal = useMemo(
    () => (anteriores.canalId === canalId ? anteriores.mensagens : []),
    [anteriores, canalId],
  );
  const mensagens = useMemo(() => {
    const recentes = pagina.data?.mensagens ?? [];
    const ids = new Set(recentes.map((m) => m.id));
    return [...antigasDoCanal.filter((m) => !ids.has(m.id)), ...recentes];
  }, [pagina.data, antigasDoCanal]);
  const temMais =
    anteriores.canalId === canalId ? anteriores.temMais : (pagina.data?.tem_mais ?? false);
  const [buscandoAnteriores, setBuscandoAnteriores] = useState(false);

  async function verAnteriores() {
    const primeira = mensagens[0];
    if (!canalId || !primeira) return;
    setBuscandoAnteriores(true);
    try {
      const mais = await buscarMensagensAnteriores(canalId, primeira.created_at);
      setAnteriores({
        canalId,
        mensagens: [...mais.mensagens, ...antigasDoCanal],
        temMais: mais.tem_mais,
      });
    } finally {
      setBuscandoAnteriores(false);
    }
  }

  // Ler é ver: com o canal aberto, cada novidade (mensagem ou resposta) marca o
  // canal como lido até agora, e o número do menu acompanha.
  const novidadeMaisRecente = useMemo(() => {
    let maior = "";
    for (const m of pagina.data?.mensagens ?? []) {
      if (m.created_at > maior) maior = m.created_at;
      if (m.ultima_resposta_em && m.ultima_resposta_em > maior) maior = m.ultima_resposta_em;
    }
    return maior;
  }, [pagina.data]);
  const marcado = useRef("");
  const marcar = marcarLido.mutate;
  useEffect(() => {
    if (!canalId || !pagina.data || arquivado) return;
    const chave = `${canalId}|${novidadeMaisRecente}`;
    if (marcado.current === chave) return;
    marcado.current = chave;
    marcar(canalId);
  }, [canalId, novidadeMaisRecente, pagina.data, arquivado, marcar]);

  // Desce até o fim ao trocar de canal e quando chega mensagem nova.
  const rolagem = useRef<HTMLDivElement>(null);
  const ultimaId = pagina.data?.mensagens.at(-1)?.id ?? "";
  useEffect(() => {
    const el = rolagem.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [canalId, ultimaId]);

  async function mandarNoCanal(corpo: string): Promise<boolean> {
    if (!canalId) return false;
    try {
      await enviar.mutateAsync({ canalId, corpo });
      return true;
    } catch {
      return false;
    }
  }

  async function mandarComAnexos(
    corpo: string,
    arquivos: File[],
    respostaA?: string,
  ): Promise<boolean> {
    if (!canalId) return false;
    try {
      await enviarComAnexos.mutateAsync({
        canalId,
        corpo,
        arquivos,
        resposta_a: respostaA ?? null,
      });
      if (respostaA) void pagina.refetch();
      return true;
    } catch {
      return false;
    }
  }

  // Editar e apagar valem no canal, no fio e na direta. Quem vê decide o botão;
  // a rota confere de novo (autor edita; autor ou gerente apaga).
  const gerente = !!lista.data?.gerencia;
  function acoesDe(m: Mensagem) {
    return {
      onEditar:
        !arquivado && podeEditar(m, eu.id)
          ? async (corpo: string) => {
              try {
                await editar.mutateAsync({ mensagemId: m.id, corpo });
                return true;
              } catch {
                return false;
              }
            }
          : undefined,
      onApagar: podeApagar(m, eu.id, gerente)
        ? async () => {
            await apagar.mutateAsync(m.id).catch(() => undefined);
          }
        : undefined,
    };
  }

  async function mandarNoFio(corpo: string): Promise<boolean> {
    if (!canalId || !fio.data) return false;
    try {
      await enviar.mutateAsync({ canalId, corpo, resposta_a: fio.data.mensagem.id });
      void pagina.refetch();
      return true;
    } catch {
      return false;
    }
  }

  const podeArquivar = !!canal && !direta && (lista.data?.gerencia || canal.criado_por === eu.id);
  // Erro só vira aviso quando não há nada para mostrar: falha de uma releitura
  // com a conversa já na tela não troca a conversa por um aviso.
  const erroNaConversa = pagina.isError && !pagina.data;

  return (
    // A mesma conta do Inbox: tira as faixas, o topo, o cabeçalho da área e o
    // respiro da casca, e lê a reserva do rodapé (a barra do celular) em vez de
    // chutar. É isso que deixa a caixa de escrever acima da barra de baixo.
    <div className="flex h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px)))] min-h-[320px] gap-4 md:min-h-[420px]">
      <NoCabecalho>
        <Button
          aria-label={t("Novo canal")}
          className="max-md:w-11 max-md:px-0"
          onClick={() => setCriando(true)}
        >
          <Plus weight="bold" aria-hidden />
          <span className="max-md:hidden">{t("Novo canal")}</span>
        </Button>
      </NoCabecalho>

      {/* ---- Canais e mensagens diretas ---- */}
      <ListaDoChat
        className={canalNaUrl ? "hidden md:flex" : "flex"}
        canais={canais}
        diretas={diretas}
        arquivados={arquivados}
        colegas={colegas}
        equipe={equipe}
        canalId={canalId}
        carregandoCanais={lista.isLoading}
        erroNosCanais={lista.isError && !lista.data}
        onTentarDeNovo={() => void lista.refetch()}
        carregandoColegas={membros.isLoading}
        verArquivados={verArquivados}
        onAlternarArquivados={() => setVerArquivados((v) => !v)}
        abrindoDireta={abrirDireta.isPending}
        onAbrirCanal={(id) => irPara(id, null)}
        onConversarCom={conversarCom}
        onNovoCanal={() => setCriando(true)}
      />

      {/* ---- Conversa do canal ---- */}
      <section
        className={cn(
          PAINEL,
          // Com o fio aberto, a conversa do canal só fica ao lado em tela bem
          // larga; abaixo disso o fio toma o lugar dela, e o X do fio volta.
          fioId ? "hidden 2xl:flex" : canalNaUrl ? "flex" : "hidden md:flex",
        )}
        aria-label={canal ? titulo : t("Canal")}
      >
        {/* Abrindo a direta pela primeira vez: o canal anterior sai da frente na
            hora. Sem isso, quem digitasse durante a criação mandaria a mensagem
            no canal que ainda estava na tela. */}
        {abrirDireta.isPending ? (
          <div className={CENTRO}>{t("Abrindo a conversa…")}</div>
        ) : canal ? (
          <>
            <header className={CABECA}>
              <VidroDoCabecalho />
              <Button
                size="icon"
                variant="ghost"
                className="shrink-0 md:hidden"
                aria-label={t("Voltar aos canais")}
                onClick={() => irPara(null, null)}
              >
                <CaretLeft size={16} aria-hidden />
              </Button>
              {direta && (
                <span className="relative shrink-0">
                  <FotoDaPessoa
                    nome={pessoas.get(com ?? "")?.nome}
                    url={pessoas.get(com ?? "")?.foto}
                    className="h-10 w-10"
                  />
                  {presencaDeCom && (
                    <span
                      aria-hidden
                      data-presenca={presencaDeCom}
                      className={cn(
                        "absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-surface",
                        presencaDeCom === "online" ? "bg-success" : "bg-neutral-400",
                      )}
                    />
                  )}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <h2
                  className="truncate text-[15px] leading-tight font-bold text-foreground md:text-lg md:tracking-[-0.01em]"
                  data-testid="titulo-da-conversa"
                >
                  {titulo}
                </h2>
                {direta ? (
                  <p className="truncate text-[13px] text-muted-foreground">
                    {t("Conversa direta, só vocês dois veem.")}
                  </p>
                ) : (
                  (canal.descricao || rotuloDePessoas) && (
                    // No computador vale a descrição do canal; no celular, quantas
                    // pessoas estão nele. Sem descrição, a contagem nos dois.
                    <p className="truncate text-[13px] text-muted-foreground">
                      {canal.descricao ? (
                        <>
                          <span className={rotuloDePessoas ? "max-md:hidden" : undefined}>
                            {t(canal.descricao)}
                          </span>
                          {rotuloDePessoas && <span className="md:hidden">{rotuloDePessoas}</span>}
                        </>
                      ) : (
                        rotuloDePessoas
                      )}
                    </p>
                  )
                )}
              </div>
              {/* Entre `md` e `lg` a conversa fica estreita ao lado da lista: as
                  fotos saem para o nome do canal caber. No celular a contagem
                  já está escrita embaixo do nome, então o "+N" não repete. */}
              {!direta && fotosNoCabecalho.length > 0 && (
                <ul
                  aria-hidden
                  title={rotuloDePessoas}
                  data-testid="pessoas-do-canal"
                  className="flex shrink-0 -space-x-2 md:max-lg:hidden"
                >
                  {fotosNoCabecalho.map((m) => (
                    <li key={m.user_id}>
                      <FotoDaPessoa
                        nome={m.full_name}
                        url={m.avatar_url}
                        className="h-10 w-10 ring-2 ring-surface"
                      />
                    </li>
                  ))}
                  {restoNoCabecalho > 0 && (
                    <li className="grid h-10 min-w-10 place-items-center rounded-full bg-surface-elevated px-1.5 text-xs font-medium text-muted-foreground tabular-nums ring-2 ring-surface max-md:hidden">
                      +{restoNoCabecalho}
                    </li>
                  )}
                </ul>
              )}
              {podeArquivar && (
                // Base E: botão redondo de ícone no canto do cabeçalho, como no
                // desenho; o nome ("Arquivar" ou "Desarquivar") segue no leitor
                // de tela e na dica.
                <Button
                  size="icon"
                  variant="secondary"
                  className="shrink-0"
                  title={arquivado ? t("Desarquivar") : t("Arquivar")}
                  disabled={arquivarCanal.isPending}
                  onClick={() =>
                    arquivarCanal.mutate(
                      { canalId: canal.id, arquivado: !arquivado },
                      {
                        onSuccess: () => {
                          void pagina.refetch();
                          if (!arquivado) irPara(null, null);
                        },
                      },
                    )
                  }
                >
                  <Archive aria-hidden />
                  <span className="sr-only">{arquivado ? t("Desarquivar") : t("Arquivar")}</span>
                </Button>
              )}
            </header>
            {arquivado && (
              <p className="shrink-0 bg-surface-elevated px-5 py-2 text-[13px] text-muted-foreground max-md:rounded-xl max-md:px-4 md:border-b md:border-border">
                {t("Este canal está arquivado. O histórico fica, mas ninguém escreve nele.")}
              </p>
            )}
            <div ref={rolagem} className={ROLAGEM}>
              {temMais && mensagens.length > 0 && (
                <div className="px-3 py-2 text-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    carregando={buscandoAnteriores}
                    onClick={() => void verAnteriores()}
                  >
                    {t("Ver mensagens anteriores")}
                  </Button>
                </div>
              )}
              {pagina.isLoading && <EsqueletoDeMensagens />}
              {erroNaConversa && (
                <div className="px-5 py-10 text-center">
                  <p className="text-[15px] text-muted-foreground lg:text-sm">
                    {t("Não foi possível carregar agora.")}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-3"
                    onClick={() => void pagina.refetch()}
                  >
                    {t("Tentar de novo")}
                  </Button>
                </div>
              )}
              {/* No meio da área da conversa, e não preso no alto com a tela
                  vazia embaixo. */}
              {!pagina.isLoading && !erroNaConversa && mensagens.length === 0 && (
                <div className="flex min-h-full items-center justify-center">
                  <EmptyState
                    icon={ChatCircle}
                    headline={
                      direta
                        ? t("Nada por aqui ainda. Comece a conversa.")
                        : t("Nada por aqui ainda. Escreva a primeira mensagem do canal.")
                    }
                  />
                </div>
              )}
              {mensagens.map((m) => (
                <MensagemDoChat
                  key={m.id}
                  mensagem={m}
                  fio={{ respostas: m.respostas, ultima_resposta_em: m.ultima_resposta_em }}
                  destacada={m.id === fio.data?.mensagem.id}
                  foto={pessoas.get(m.autor_id ?? "")?.foto}
                  onAbrirFio={() => irPara(canal.id, m.id)}
                  {...acoesDe(m)}
                />
              ))}
            </div>
            <CampoDaMensagem
              placeholder={
                arquivado
                  ? t("Canal arquivado")
                  : direta
                    ? `${t("Mensagem para")} ${nomeDeCom}`
                    : `${t("Mensagem em")} #${canal.nome}`
              }
              desabilitado={arquivado}
              enviando={enviar.isPending || enviarComAnexos.isPending}
              onEnviar={mandarNoCanal}
              onEnviarComAnexos={(corpo, arquivos) => mandarComAnexos(corpo, arquivos)}
              mencionaveis={direta && com ? [com] : undefined}
            />
          </>
        ) : lista.isLoading ? (
          <div className="flex-1 md:py-2">
            <EsqueletoDeMensagens />
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState
              icon={ChatsCircle}
              headline={t("Escolha um canal ou um colega para conversar.")}
            />
          </div>
        )}
      </section>

      {/* ---- Fio ---- */}
      {fioId && (
        <aside
          className={cn(PAINEL, "flex 2xl:w-96 2xl:flex-none")}
          aria-label={t("Conversa em fio")}
        >
          <header className={CABECA}>
            <VidroDoCabecalho />
            <h2 className="min-w-0 flex-1 truncate text-[15px] leading-tight font-semibold text-foreground max-md:pl-3 md:text-lg md:tracking-[-0.01em]">
              {t("Conversa em fio")}
            </h2>
            <Button
              size="icon"
              variant="ghost"
              className="shrink-0"
              aria-label={t("Fechar o fio")}
              onClick={() => irPara(canalId, null)}
            >
              <X size={16} aria-hidden />
            </Button>
          </header>
          <div className={ROLAGEM}>
            {fio.isLoading && <EsqueletoDeMensagens />}
            {fio.isError && (
              <p className="px-5 py-6 text-[15px] text-muted-foreground max-md:px-1 lg:text-sm">
                {t("Mensagem não encontrada.")}
              </p>
            )}
            {fio.data && (
              <>
                <MensagemDoChat
                  mensagem={fio.data.mensagem}
                  foto={pessoas.get(fio.data.mensagem.autor_id ?? "")?.foto}
                  {...acoesDe(fio.data.mensagem)}
                />
                <p className="px-5 py-2 text-[13px] text-muted-foreground max-md:px-1 md:border-b md:border-border md:bg-surface-elevated/50">
                  {fio.data.respostas.length === 1
                    ? t("1 resposta")
                    : `${fio.data.respostas.length} ${t("respostas")}`}
                </p>
                {fio.data.respostas.map((r) => (
                  <MensagemDoChat
                    key={r.id}
                    mensagem={r}
                    foto={pessoas.get(r.autor_id ?? "")?.foto}
                    {...acoesDe(r)}
                  />
                ))}
              </>
            )}
          </div>
          <CampoDaMensagem
            placeholder={arquivado ? t("Canal arquivado") : t("Responder no fio")}
            desabilitado={arquivado || !fio.data}
            enviando={enviar.isPending || enviarComAnexos.isPending}
            onEnviar={mandarNoFio}
            onEnviarComAnexos={(corpo, arquivos) =>
              fio.data
                ? mandarComAnexos(corpo, arquivos, fio.data.mensagem.id)
                : Promise.resolve(false)
            }
            mencionaveis={direta && com ? [com] : undefined}
          />
        </aside>
      )}

      {/* A chave remonta o formulário a cada abertura: nasce sempre vazio. */}
      <NovoCanal
        key={criando ? "aberto" : "fechado"}
        aberto={criando}
        onFechar={() => setCriando(false)}
        salvando={criarCanal.isPending}
        onCriar={(nome, descricao) =>
          criarCanal.mutate(
            { nome, descricao },
            {
              onSuccess: (novo) => {
                setCriando(false);
                irPara(novo.id, null);
              },
            },
          )
        }
      />
    </div>
  );
}

function NovoCanal({
  aberto,
  onFechar,
  salvando,
  onCriar,
}: {
  aberto: boolean;
  onFechar: () => void;
  salvando: boolean;
  onCriar: (nome: string, descricao: string | null) => void;
}) {
  const t = useT();
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const normalizado = normalizarNomeDoCanal(nome);
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Novo canal")}</DialogTitle>
          <DialogDescription>
            {t("Um assunto por canal: vendas, pós-venda, plantão.")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (normalizado) onCriar(normalizado, descricao.trim() || null);
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>{t("Nome do canal")}</span>
            <Input
              value={nome}
              maxLength={40}
              onChange={(e) => setNome(e.target.value)}
              autoFocus
            />
            {nome && normalizado !== nome && (
              <span className="block text-xs text-muted-foreground">
                {t("Fica assim:")} #{normalizado || "…"}
              </span>
            )}
          </label>
          <label className="block space-y-1 text-sm">
            <span>{t("Para que serve (opcional)")}</span>
            <Input
              value={descricao}
              maxLength={200}
              onChange={(e) => setDescricao(e.target.value)}
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onFechar}>
              {t("Cancelar")}
            </Button>
            <Button type="submit" disabled={!normalizado} carregando={salvando}>
              {t("Criar canal")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
