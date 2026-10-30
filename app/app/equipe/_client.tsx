"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { CampoDaMensagem } from "@/components/chat-da-equipe/CampoDaMensagem";
import { MensagemDoChat } from "@/components/chat-da-equipe/MensagemDoChat";
import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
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
import {
  normalizarNomeDoCanal,
  outraPessoa,
  podeApagar,
  podeEditar,
  type MensagemComFio,
  type MensagemDoChat as Mensagem,
} from "@/lib/chat-da-equipe/regras";
import { rotuloDoAtendente } from "@/lib/users/rotulo-do-atendente";
import { Archive, CaretLeft, Plus, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * Nautilus: a tela do chat da equipe.
 *
 * Três colunas no computador (canais e mensagens diretas, conversa aberta, fio
 * aberto) e uma por vez no celular. O canal e o fio abertos moram no endereço
 * (`?canal=&fio=`), que é o mesmo link que o aviso de menção abre. A conversa
 * direta é um canal de duas pessoas: abre pela lista de colegas, com a foto.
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

  return (
    <div className="flex h-[calc(100dvh-8rem)] min-h-[420px] overflow-hidden rounded-lg border border-border bg-background md:h-[calc(100dvh-7rem)]">
      {/* ---- Canais ---- */}
      <aside
        className={cn(
          "w-full shrink-0 flex-col border-r border-border md:flex md:w-60",
          canalNaUrl ? "hidden" : "flex",
        )}
        aria-label={t("Canais e mensagens diretas")}
      >
        <div className="flex items-center justify-between px-3 py-3">
          <h1 className="text-sm font-semibold">{t("Chat da equipe")}</h1>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("Novo canal")}
            onClick={() => setCriando(true)}
          >
            <Plus size={16} aria-hidden />
          </Button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-3">
          {lista.isLoading && (
            <p className="px-2 text-xs text-muted-foreground">{t("Carregando…")}</p>
          )}
          <ul className="space-y-0.5">
            {canais.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  data-testid="canal-do-chat"
                  onClick={() => irPara(c.id, null)}
                  aria-current={c.id === canalId ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                    c.id === canalId
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-surface-elevated",
                    c.nao_lidas > 0 && c.id !== canalId && "font-semibold",
                  )}
                >
                  <span className="truncate"># {c.nome}</span>
                  {c.mencoes > 0 && c.id !== canalId && (
                    <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white">
                      @{c.mencoes}
                    </span>
                  )}
                  {c.nao_lidas > 0 && c.id !== canalId && (
                    <span
                      className={cn(
                        "rounded-full bg-red-600 px-1.5 text-[10px] font-semibold text-white tabular-nums",
                        c.mencoes > 0 ? "" : "ml-auto",
                      )}
                    >
                      {c.nao_lidas > 99 ? "99+" : c.nao_lidas}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {!lista.isLoading && canais.length === 0 && (
            <p className="px-2 py-2 text-xs text-muted-foreground">
              {t("Nenhum canal ativo. Crie um para a equipe conversar.")}
            </p>
          )}
          <button
            type="button"
            onClick={() => setVerArquivados((v) => !v)}
            className="mt-4 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            {verArquivados ? t("Esconder arquivados") : t("Ver arquivados")}
          </button>
          {verArquivados && (
            <ul className="mt-1 space-y-0.5">
              {arquivados.length === 0 && (
                <li className="px-2 text-xs text-muted-foreground">
                  {t("Nenhum canal arquivado.")}
                </li>
              )}
              {arquivados.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => irPara(c.id, null)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground",
                      c.id === canalId ? "bg-surface-elevated" : "hover:bg-surface-elevated",
                    )}
                  >
                    <Archive size={14} aria-hidden />
                    <span className="truncate">{c.nome}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h2 className="mt-5 px-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t("Mensagens diretas")}
          </h2>
          {membros.isLoading && (
            <p className="px-2 text-xs text-muted-foreground">{t("Carregando…")}</p>
          )}
          {!membros.isLoading && colegas.length === 0 && (
            <p className="px-2 text-xs text-muted-foreground">
              {t("Ninguém mais na equipe por enquanto.")}
            </p>
          )}
          <ul className="space-y-0.5">
            {colegas.map((p) => {
              const conversa = diretas.find((d) => d.com === p.user_id);
              const aberta = !!conversa && conversa.id === canalId;
              const naoLidas = conversa && !aberta ? conversa.nao_lidas : 0;
              return (
                <li key={p.user_id}>
                  <button
                    type="button"
                    data-testid="direta-do-chat"
                    disabled={abrirDireta.isPending}
                    onClick={() => conversarCom(p.user_id)}
                    aria-current={aberta ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                      aberta ? "bg-accent text-accent-foreground" : "hover:bg-surface-elevated",
                      naoLidas > 0 && "font-semibold",
                    )}
                  >
                    <FotoDaPessoa
                      nome={p.full_name}
                      url={p.avatar_url}
                      // Na linha selecionada o fundo é da cor de destaque: as iniciais
                      // ganham fundo próprio para não sumirem.
                      className={cn(
                        "h-6 w-6 text-[10px]",
                        aberta && "[&_span]:bg-background [&_span]:text-foreground",
                      )}
                    />
                    <span className="truncate">{rotuloDoAtendente(p.full_name, t)}</span>
                    {naoLidas > 0 && (
                      <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[10px] font-semibold text-white tabular-nums">
                        {naoLidas > 99 ? "99+" : naoLidas}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      {/* ---- Conversa do canal ---- */}
      <section
        className={cn(
          "min-w-0 flex-1 flex-col",
          // Com o fio aberto, a conversa do canal só fica ao lado em tela larga;
          // abaixo disso o fio toma o lugar dela, e o X do fio volta.
          fioId ? "hidden xl:flex" : canalNaUrl ? "flex" : "hidden md:flex",
        )}
        aria-label={canal ? titulo : t("Canal")}
      >
        {/* Abrindo a direta pela primeira vez: o canal anterior sai da frente na
            hora. Sem isso, quem digitasse durante a criação mandaria a mensagem
            no canal que ainda estava na tela. */}
        {abrirDireta.isPending ? (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
            {t("Abrindo a conversa…")}
          </div>
        ) : canal ? (
          <>
            <header className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Button
                size="icon"
                variant="ghost"
                className="md:hidden"
                aria-label={t("Voltar aos canais")}
                onClick={() => irPara(null, null)}
              >
                <CaretLeft size={16} aria-hidden />
              </Button>
              {direta && (
                <FotoDaPessoa
                  nome={pessoas.get(com ?? "")?.nome}
                  url={pessoas.get(com ?? "")?.foto}
                />
              )}
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold" data-testid="titulo-da-conversa">
                  {titulo}
                </h2>
                {direta ? (
                  <p className="truncate text-xs text-muted-foreground">
                    {t("Conversa direta, só vocês dois veem.")}
                  </p>
                ) : (
                  canal.descricao && (
                    <p className="truncate text-xs text-muted-foreground">{t(canal.descricao)}</p>
                  )
                )}
              </div>
              {podeArquivar && (
                <Button
                  size="sm"
                  variant="outline"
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
                  {arquivado ? t("Desarquivar") : t("Arquivar")}
                </Button>
              )}
            </header>
            {arquivado && (
              <p className="border-b border-border bg-surface-elevated px-3 py-2 text-xs text-muted-foreground">
                {t("Este canal está arquivado. O histórico fica, mas ninguém escreve nele.")}
              </p>
            )}
            <div ref={rolagem} className="flex-1 space-y-0.5 overflow-y-auto py-2">
              {temMais && mensagens.length > 0 && (
                <div className="px-3 pb-2 text-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={buscandoAnteriores}
                    onClick={() => void verAnteriores()}
                  >
                    {t("Ver mensagens anteriores")}
                  </Button>
                </div>
              )}
              {pagina.isLoading && (
                <p className="px-3 text-xs text-muted-foreground">{t("Carregando…")}</p>
              )}
              {!pagina.isLoading && mensagens.length === 0 && (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {direta
                    ? t("Nada por aqui ainda. Comece a conversa.")
                    : t("Nada por aqui ainda. Escreva a primeira mensagem do canal.")}
                </p>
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
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
            {lista.isLoading
              ? t("Carregando…")
              : t("Escolha um canal ou um colega para conversar.")}
          </div>
        )}
      </section>

      {/* ---- Fio ---- */}
      {fioId && (
        <aside
          className="flex min-w-0 flex-1 flex-col border-l border-border xl:w-96 xl:flex-none"
          aria-label={t("Conversa em fio")}
        >
          <header className="flex items-center justify-between border-b border-border px-3 py-2">
            <h2 className="text-sm font-semibold">{t("Conversa em fio")}</h2>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t("Fechar o fio")}
              onClick={() => irPara(canalId, null)}
            >
              <X size={16} aria-hidden />
            </Button>
          </header>
          <div className="flex-1 overflow-y-auto py-2">
            {fio.isLoading && (
              <p className="px-3 text-xs text-muted-foreground">{t("Carregando…")}</p>
            )}
            {fio.isError && (
              <p className="px-3 text-xs text-muted-foreground">{t("Mensagem não encontrada.")}</p>
            )}
            {fio.data && (
              <>
                <MensagemDoChat
                  mensagem={fio.data.mensagem}
                  foto={pessoas.get(fio.data.mensagem.autor_id ?? "")?.foto}
                  {...acoesDe(fio.data.mensagem)}
                />
                <p className="mx-3 my-2 border-b border-border pb-1 text-xs text-muted-foreground">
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
            <Button type="submit" disabled={!normalizado || salvando}>
              {t("Criar canal")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
