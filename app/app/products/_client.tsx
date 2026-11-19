"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty/EmptyState";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { BotaoDoCabecalho, NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { useT } from "@/hooks/i18n/useT";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiClient } from "@/lib/api/client";
import { queryDaTela } from "@/lib/catalogo/busca-da-tela";
import { MAXIMO_DE_FOTOS } from "@/lib/catalogo/fotos";
import { formatCents } from "@/lib/money";
import { precoParaCentavos, type Produto } from "@/lib/schemas/produtos";
import {
  ArrowLeft,
  ArrowRight,
  CaretRight,
  DotsThree,
  DownloadSimple,
  MagnifyingGlass,
  Package,
  Plus,
  Sparkle,
  UploadSimple,
  X,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { EdicaoDoProduto } from "./_edicao";

/**
 * O preço da lista sem ",00" quando é redondo ("R$ 350"), como o desenho
 * aprovado (revisão de 18/11/2026). Com centavos de verdade eles aparecem
 * ("R$ 249,90"). Só tira o par de zeros que fecha o número: moeda sem casa
 * decimal ("Gs. 250.000") não tem o que tirar e sai como estava.
 */
/**
 * Celular (abaixo de `md`), lido do navegador. No servidor e na primeira
 * pintura é `false`: o texto do computador, que é o mais completo.
 */
const CONSULTA_DO_CELULAR = "(max-width: 767.98px)";
// Sem `matchMedia` (jsdom, navegador antigo) vale o texto do computador.
function inscreverNoCelular(aviso: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(CONSULTA_DO_CELULAR);
  mq.addEventListener("change", aviso);
  return () => mq.removeEventListener("change", aviso);
}
function ehCelular(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(CONSULTA_DO_CELULAR).matches;
}

function precoDaLista(cents: number, moeda: string): string {
  const texto = formatCents(cents, moeda);
  return cents % 100 === 0 ? texto.replace(/[.,]00(?=\D*$)/, "") : texto;
}

interface Textos {
  titulo: string;
  subtitulo: string;
  vazio: string;
  vazioDica: string;
}

interface ResumoDaImportacao {
  total_linhas: number;
  criados: number;
  atualizados: number;
  erros: Array<{ linha: number; motivo: string }>;
  colunas_ignoradas: string[];
}

interface Rascunho {
  codigo: string;
  nome: string;
  marca: string;
  categoria: string;
  preco: string;
  custo: string;
  quantidade: string;
  controla_estoque: boolean;
}

const VAZIO: Rascunho = {
  codigo: "",
  nome: "",
  marca: "",
  categoria: "",
  preco: "",
  custo: "",
  quantidade: "0",
  controla_estoque: true,
};

/** As duas partes do painel do produto: os dados e as fotos. */
type ParteDoPainel = "dados" | "fotos";

/** O rótulo de um campo do formulário, com o campo por dentro. */
const ROTULO_DO_CAMPO = "flex flex-col gap-1.5 text-[13px] font-medium text-foreground";

function doRascunho(
  r: Rascunho,
  t: (s: string) => string,
): Record<string, unknown> | { erro: string } {
  const preco_cents = precoParaCentavos(r.preco);
  if (preco_cents === null) return { erro: t("Preço inválido. Escreva assim: 5.499,00") };
  const custo_cents = r.custo.trim() === "" ? null : precoParaCentavos(r.custo);
  if (r.custo.trim() !== "" && custo_cents === null) return { erro: t("Custo inválido.") };

  return {
    codigo: r.codigo.trim(),
    nome: r.nome.trim(),
    ...(r.marca.trim() ? { marca: r.marca.trim() } : {}),
    ...(r.categoria.trim() ? { categoria: r.categoria.trim() } : {}),
    preco_cents,
    custo_cents,
    controla_estoque: r.controla_estoque,
    quantidade: Number(r.quantidade) || 0,
  };
}

/**
 * As fotos de UM produto: pôr, tirar e trocar a ordem. A primeira é a capa, e é
 * na ordem daqui que o atendente de IA as manda ao cliente.
 *
 * Toda mudança vai ao servidor e volta pelo `router.refresh()`: as URLs são
 * assinadas pela página, e a lista que vale é a do banco.
 */
function FotosDoProduto({ produto, urls }: { produto: Produto; urls: Record<string, string> }) {
  const t = useT();
  const router = useRouter();
  const [ocupado, setOcupado] = React.useState(false);
  const entradaRef = React.useRef<HTMLInputElement>(null);
  const fotos = produto.fotos ?? [];

  async function subir(arquivo: File) {
    setOcupado(true);
    try {
      const form = new FormData();
      form.append("file", arquivo);
      const res = await fetch(`/api/v1/products/${produto.id}/fotos`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        toast.error(json?.error?.message ?? t("Não consegui enviar a foto."));
        return;
      }
      toast.success(t("Foto adicionada"));
      router.refresh();
    } catch {
      toast.error(t("Não consegui enviar a foto."));
    } finally {
      setOcupado(false);
      if (entradaRef.current) entradaRef.current.value = "";
    }
  }

  async function gravarOrdem(nova: string[], aviso: string) {
    setOcupado(true);
    try {
      await apiClient.put(`/api/v1/products/${produto.id}/fotos`, { fotos: nova });
      toast.success(aviso);
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setOcupado(false);
    }
  }

  function mover(i: number, delta: -1 | 1) {
    const nova = [...fotos];
    [nova[i], nova[i + delta]] = [nova[i + delta]!, nova[i]!];
    void gravarOrdem(nova, t("Ordem das fotos salva"));
  }

  return (
    <div className="flex flex-col gap-3 py-2" data-testid={`fotos-${produto.codigo}`}>
      <p className="text-[13px] leading-snug text-muted-foreground">
        {t(
          "A primeira foto é a capa. O atendente de IA manda as fotos nesta ordem quando apresenta o produto.",
        )}
      </p>
      {fotos.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {fotos.map((caminho, i) => (
            <li key={caminho} className="w-28" data-testid="foto-do-produto">
              {urls[caminho] ? (
                // URL assinada e curta, de outro host: `next/image` exigiria allowlist no build.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={urls[caminho]}
                  alt={`${produto.nome} — ${t("foto")} ${i + 1}`}
                  className="size-28 rounded-lg object-cover"
                />
              ) : (
                <div className="flex size-28 items-center justify-center rounded-lg bg-surface-elevated text-xs text-muted-foreground">
                  {t("Sem prévia")}
                </div>
              )}
              <div className="mt-1 flex justify-between">
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={ocupado || i === 0}
                  onClick={() => mover(i, -1)}
                  aria-label={t("Mover a foto para a esquerda")}
                >
                  <ArrowLeft aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={ocupado}
                  onClick={() =>
                    void gravarOrdem(
                      fotos.filter((c) => c !== caminho),
                      t("Foto removida"),
                    )
                  }
                  aria-label={t("Remover a foto")}
                  data-testid="remover-foto"
                >
                  <X aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={ocupado || i === fotos.length - 1}
                  onClick={() => mover(i, 1)}
                  aria-label={t("Mover a foto para a direita")}
                >
                  <ArrowRight aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        ref={entradaRef}
        type="file"
        accept="image/jpeg,image/png"
        className="hidden"
        data-testid="arquivo-foto"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void subir(f);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          disabled={ocupado || fotos.length >= MAXIMO_DE_FOTOS}
          onClick={() => entradaRef.current?.click()}
          data-testid="adicionar-foto"
        >
          {ocupado ? t("Salvando…") : t("Adicionar foto")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t("JPG ou PNG, até 5 MB. No máximo 5 fotos.")}
        </span>
      </div>
    </div>
  );
}

export function ProdutosClient({
  inicial,
  total,
  pagina,
  porPagina,
  buscaInicial,
  urlsDasFotos,
  podeEditar,
  textos,
}: {
  /** A página atual, já filtrada no servidor (ver `lib/catalogo/busca-da-tela.ts`). */
  inicial: Produto[];
  /** Quantos produtos casam com a busca no catálogo INTEIRO, não só nesta página. */
  total: number;
  pagina: number;
  porPagina: number;
  buscaInicial: string;
  urlsDasFotos: Record<string, string>;
  podeEditar: boolean;
  textos: Textos;
}) {
  const t = useT();
  const router = useRouter();
  const [busca, setBusca] = React.useState(buscaInicial);
  const [carregando, iniciarNavegacao] = React.useTransition();
  const celular = React.useSyncExternalStore(inscreverNoCelular, ehCelular, () => false);

  // A URL pode mudar sem passar pela caixa: Voltar/Avançar do navegador, ou um
  // link. A página não remonta quando só as searchParams mudam, então a caixa
  // precisa acompanhar — senão o debounce abaixo via a caixa diferente da URL e
  // mandava de volta para a busca antiga. Quando a URL muda POR CAUSA da caixa
  // (o termo já é o mesmo, sem os espaços das pontas), nada a fazer: reescrever
  // a caixa tiraria o espaço que a pessoa acabou de digitar.
  const [buscaDaUrl, setBuscaDaUrl] = React.useState(buscaInicial);
  if (buscaInicial !== buscaDaUrl) {
    setBuscaDaUrl(buscaInicial);
    if (busca.trim() !== buscaInicial) setBusca(buscaInicial);
  }
  const [criando, setCriando] = React.useState(false);
  const [rascunho, setRascunho] = React.useState<Rascunho>(VAZIO);
  const [salvando, setSalvando] = React.useState(false);
  const [importando, setImportando] = React.useState(false);
  const [resumo, setResumo] = React.useState<ResumoDaImportacao | null>(null);
  const arquivoRef = React.useRef<HTMLInputElement>(null);
  // O painel do produto (base E): uma gaveta só, com os dados e as fotos. Antes
  // eram dois painéis que abriam embaixo da linha.
  const [aberto, setAberto] = React.useState<{ id: string; parte: ParteDoPainel } | null>(null);

  // A busca vai à URL — e a URL, ao servidor, que procura no catálogo INTEIRO.
  // Antes ela filtrava no navegador só os 500 que a página tinha trazido.
  const irPara = React.useCallback(
    (termo: string, novaPagina: number) => {
      const destino = queryDaTela(termo, novaPagina) || "?";
      iniciarNavegacao(() => router.replace(destino, { scroll: false }));
    },
    [router],
  );

  React.useEffect(() => {
    if (busca.trim() === buscaInicial) return;
    // Espera a pessoa parar de digitar: cada consulta conta o catálogo inteiro.
    const timer = window.setTimeout(() => irPara(busca, 1), 350);
    return () => window.clearTimeout(timer);
  }, [busca, buscaInicial, irPara]);

  const primeiro = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const ultimo = Math.min(pagina * porPagina, total);

  // O produto do painel sai da lista que o servidor mandou: depois de um
  // `router.refresh()` o painel mostra a linha nova (as fotos, o preço), e se o
  // produto saiu da página (busca, troca de página) o painel fecha sozinho.
  const produtoAberto = aberto ? (inicial.find((p) => p.id === aberto.id) ?? null) : null;

  async function salvar() {
    const corpo = doRascunho(rascunho, t);
    if ("erro" in corpo) {
      toast.error(corpo.erro as string);
      return;
    }
    setSalvando(true);
    try {
      await apiClient.post("/api/v1/products", corpo);
      toast.success(t("Produto cadastrado"));
      setRascunho(VAZIO);
      setCriando(false);
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setSalvando(false);
    }
  }

  async function importar(arquivo: File) {
    setImportando(true);
    setResumo(null);
    try {
      const form = new FormData();
      form.append("file", arquivo);
      const res = await fetch("/api/v1/products/import", { method: "POST", body: form });
      const json = (await res.json()) as
        { data: ResumoDaImportacao } | { error?: { message?: string } };
      if (!res.ok || !("data" in json)) {
        const msg = "error" in json ? json.error?.message : undefined;
        toast.error(msg ?? t("Não consegui ler essa planilha."));
        return;
      }
      // O resumo fica NA TELA, não num toast que some em 4 segundos: quem
      // importou 300 produtos precisa ler quais linhas foram recusadas e por quê.
      setResumo(json.data);
      router.refresh();
    } catch {
      toast.error(t("Não consegui enviar o arquivo."));
    } finally {
      setImportando(false);
      if (arquivoRef.current) arquivoRef.current.value = "";
    }
  }

  async function alternarAtivo(p: Produto) {
    try {
      await apiClient.patch(`/api/v1/products/${p.id}`, { ativo: !p.ativo });
      toast.success(p.ativo ? t("Produto desativado") : t("Produto reativado"));
      router.refresh();
    } catch (e) {
      showApiError(e);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4" data-testid="tela-produtos">
      {/* O título da tela ("Clientes") e as abas são do cabeçalho da casca; este
          nomeia a região. */}
      <h2 className="sr-only">{textos.titulo}</h2>

      {podeEditar ? (
        // Os dois botões da tela moram no cabeçalho da casca. No celular fica só
        // o "+" (o desenho tem um botão só ali): importar e baixar o modelo vão
        // para o "…" ao lado da busca, logo abaixo.
        <NoCabecalho>
          <Button
            variant="outline"
            disabled={importando}
            onClick={() => arquivoRef.current?.click()}
            className="max-md:hidden"
            data-testid="importar-planilha"
          >
            <DownloadSimple aria-hidden />
            <span>{importando ? t("Importando…") : t("Importar planilha")}</span>
          </Button>
          <BotaoDoCabecalho
            icone={Plus}
            rotulo={t("Novo produto")}
            onClick={() => setCriando(true)}
            data-testid="novo-produto"
          />
        </NoCabecalho>
      ) : null}

      <div className="flex items-center gap-2 md:gap-3">
        <div className="relative min-w-0 flex-1 md:w-80 md:flex-none md:shrink-0">
          <MagnifyingGlass
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-neutral-500"
          />
          <Input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            // No celular o texto inteiro era cortado em "…ou mar": lá o campo
            // diz só "Buscar produto", e o nome acessível segue completo.
            placeholder={celular ? t("Buscar produto") : t("Buscar por nome, código ou marca")}
            aria-label={t("Buscar por nome, código ou marca")}
            // Pílula sem contorno, como a busca de Contatos e o desenho.
            className="rounded-full border-transparent bg-surface pl-10 shadow-xs"
            data-testid="busca-produto"
          />
        </div>
        {podeEditar ? (
          <>
            {/* O campo de arquivo fica aqui, e não no cabeçalho: ele precisa
                existir mesmo onde a casca não desenha o lugar dos botões. */}
            <input
              ref={arquivoRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              data-testid="arquivo-planilha"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importar(f);
              }}
            />
            {/* Rota de API que devolve o arquivo com `content-disposition:
                attachment` — é download, não navegação de página, e `<Link>` do
                Next faria navegação de cliente para algo que não é tela. */}
            <a
              href="/api/v1/products/import"
              download="modelo-catalogo.csv"
              className="hidden min-h-11 items-center gap-1.5 text-sm font-medium text-accent hover:underline md:ml-auto md:inline-flex lg:min-h-9"
              data-testid="modelo-planilha"
            >
              <DownloadSimple aria-hidden className="size-4 shrink-0" />
              {t("Baixar planilha modelo")}
            </a>
            {/* No celular o cabeçalho leva só o "+": importar e baixar o modelo
                moram aqui, no "…" ao lado da busca (revisão visual, lote 3). */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t("Mais ações")}
                  className="shrink-0 md:hidden"
                  data-testid="mais-acoes-produtos"
                >
                  <DotsThree weight="bold" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  className="min-h-11"
                  disabled={importando}
                  onSelect={() => arquivoRef.current?.click()}
                >
                  <UploadSimple aria-hidden />
                  {importando ? t("Importando…") : t("Importar planilha")}
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-h-11">
                  <a href="/api/v1/products/import" download="modelo-catalogo.csv">
                    <DownloadSimple aria-hidden />
                    {t("Baixar planilha modelo")}
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null}
      </div>

      {/* O aviso de para que serve o catálogo: é o subtítulo que a tela já tinha.
          Neutro desde a revisão de 19/11/2026: a faixa azul de largura inteira
          disputava com a lista, que é o que a tela existe para mostrar. */}
      <p className="flex items-start gap-2.5 rounded-xl bg-surface px-4 py-3 text-[15px] leading-snug text-muted-foreground lg:text-sm">
        <Sparkle aria-hidden className="mt-0.5 size-[18px] shrink-0" />
        {textos.subtitulo}
      </p>

      {resumo ? (
        <div
          className="rounded-xl bg-surface p-4 text-sm shadow-sm sm:p-5"
          data-testid="resumo-importacao"
        >
          <p className="ds-titulo-de-cartao text-foreground">
            {resumo.criados} {t("novos")} · {resumo.atualizados} {t("atualizados")} ·{" "}
            {resumo.total_linhas} {t("linhas na planilha")}
          </p>
          {resumo.colunas_ignoradas.length > 0 ? (
            <p className="mt-2 text-muted-foreground">
              {t("Não usei estas colunas:")} {resumo.colunas_ignoradas.join(", ")}.
            </p>
          ) : null}
          {resumo.erros.length > 0 ? (
            <div className="mt-3">
              <p className="font-medium">{t("Linhas que não entraram:")}</p>
              <ul className="mt-1 space-y-0.5 text-muted-foreground">
                {resumo.erros.slice(0, 20).map((e) => (
                  <li key={`${e.linha}-${e.motivo}`}>
                    {t("Linha")} {e.linha}: {e.motivo}
                  </li>
                ))}
              </ul>
              {resumo.erros.length > 20 ? (
                <p className="mt-1 text-muted-foreground">
                  {t("…e mais")} {resumo.erros.length - 20}.
                </p>
              ) : null}
            </div>
          ) : null}
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => setResumo(null)}>
            {t("Fechar")}
          </Button>
        </div>
      ) : null}

      {inicial.length === 0 && buscaInicial !== "" ? (
        <div className="rounded-xl bg-surface shadow-sm" data-testid="produtos-busca-vazia">
          <EmptyState
            icon={MagnifyingGlass}
            headline={t("Nenhum produto encontrado para essa busca")}
          />
        </div>
      ) : inicial.length === 0 ? (
        <div className="rounded-xl bg-surface shadow-sm" data-testid="produtos-vazio">
          <EmptyState
            icon={Package}
            headline={textos.vazio}
            subcopy={textos.vazioDica}
            primary={
              podeEditar ? { label: t("Novo produto"), onClick: () => setCriando(true) } : undefined
            }
          />
        </div>
      ) : (
        // No celular cada produto é um cartão; a partir de `md` as linhas moram
        // num cartão só, com um separador fino entre elas.
        <ul
          className={cn(
            "flex flex-col gap-2 md:gap-0 md:overflow-hidden md:rounded-xl md:bg-surface md:shadow-sm",
            carregando && "opacity-60",
          )}
          aria-busy={carregando}
          data-testid="lista-produtos"
        >
          {inicial.map((p) => {
            const capa = p.fotos?.[0] ? urlsDasFotos[p.fotos[0]] : undefined;
            const noPainel = produtoAberto?.id === p.id;
            const miniatura = capa ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={capa} alt="" data-capa="" className="h-10 w-10 rounded-md object-cover" />
            ) : (
              <Package aria-hidden className="size-5" />
            );
            return (
              <li
                key={p.id}
                data-testid={`produto-${p.codigo}`}
                className={cn(
                  "relative flex items-center gap-3 rounded-xl bg-surface px-4 py-3 shadow-sm",
                  "md:grid md:grid-cols-[auto_minmax(0,1fr)_10rem_9rem_auto_auto] md:gap-4 md:rounded-none md:px-5 md:shadow-none",
                  "md:border-b md:border-border md:last:border-b-0",
                  podeEditar && "transition-colors duration-fast hover:bg-surface-elevated/60",
                  noPainel && "bg-accent-50",
                )}
              >
                {podeEditar ? (
                  // A miniatura é a porta das fotos. O texto "Fotos (n)" fica só
                  // para o leitor de tela: a foto (ou o ícone) já diz o resto.
                  <button
                    type="button"
                    onClick={() => setAberto({ id: p.id, parte: "fotos" })}
                    aria-expanded={noPainel && aberto?.parte === "fotos"}
                    data-testid={`abrir-fotos-${p.codigo}`}
                    // 40px no computador (44px no toque). Fundo neutro: sete
                    // ladrilhos azuis repetiam a cor de ação em toda linha.
                    className="relative z-10 grid size-11 shrink-0 place-items-center rounded-lg bg-neutro-bg text-neutro-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:size-10"
                  >
                    {miniatura}
                    <span className="sr-only">
                      {t("Fotos")} ({p.fotos?.length ?? 0})
                    </span>
                  </button>
                ) : (
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-neutro-bg text-neutro-fg lg:size-10">
                    {miniatura}
                  </span>
                )}

                {/* `md:contents`: no celular a categoria fica embaixo do nome; a
                    partir de `md` ela é uma coluna da grade. */}
                <div className="min-w-0 flex-1 md:contents">
                  <div className="min-w-0">
                    {/* Nome em negrito e maior, sem risco quando desligado: o
                        interruptor já diz que a IA não cita (revisão de
                        18/11/2026). O cinza continua marcando o desligado. */}
                    <p
                      className={cn(
                        // 15px seminegrito numa linha de lista; 20px era
                        // tamanho de título (revisão de 19/11/2026).
                        // No celular o nome quebra em até duas linhas: cortado,
                        // "Tratamento de c…" não dizia qual tratamento era.
                        "truncate text-base leading-snug font-bold max-md:line-clamp-2 max-md:whitespace-normal md:text-[15px] md:font-semibold",
                        p.ativo ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {p.nome}
                    </p>
                    {/* O código e o estoque, só no computador: o cartão do
                        celular é nome e categoria, como no desenho, e o resto
                        está no painel do produto. "Sem controle de estoque" saiu
                        da linha: o estoque só aparece de quem o controla. */}
                    <p className="truncate text-[13px] leading-snug text-muted-foreground max-md:hidden">
                      {p.codigo}
                      {p.marca ? ` · ${p.marca}` : ""}
                      {p.controla_estoque ? ` · ${p.quantidade} ${t("em estoque")}` : ""}
                    </p>
                  </div>
                  {p.categoria ? (
                    <div className="mt-1 flex min-w-0 md:mt-0">
                      <Badge variant="neutral" className="max-w-full">
                        <span className="truncate">{p.categoria}</span>
                      </Badge>
                    </div>
                  ) : (
                    <span aria-hidden className="hidden md:block" />
                  )}
                </div>

                <span
                  data-preco=""
                  className="shrink-0 text-lg font-light text-foreground tabular-nums md:text-[15px] md:font-medium"
                >
                  {precoDaLista(p.preco_cents, p.moeda)}
                </span>

                {podeEditar ? (
                  <>
                    {/* Produto desativado sai da busca do atendente de IA: é
                        isso que o interruptor liga e desliga. */}
                    <span className="relative z-10 hidden items-center gap-3 md:flex">
                      <span className="text-[13px] text-muted-foreground">
                        {t("IA pode citar")}
                      </span>
                      <Switch
                        checked={p.ativo}
                        onCheckedChange={() => void alternarAtivo(p)}
                        aria-label={p.ativo ? t("Desativar") : t("Reativar")}
                        data-testid={`alternar-${p.codigo}`}
                      />
                    </span>
                    {/* O `::after` estica o botão pela linha inteira: tocar em
                        qualquer ponto dela abre o painel do produto. A miniatura
                        e o interruptor ficam por cima (`z-10`). */}
                    <button
                      type="button"
                      onClick={() => setAberto({ id: p.id, parte: "dados" })}
                      aria-label={`${t("Editar")} ${p.nome}`}
                      aria-expanded={noPainel && aberto?.parte === "dados"}
                      data-testid={`editar-${p.codigo}`}
                      className="grid size-6 shrink-0 place-items-center rounded-full text-neutral-400 after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset md:after:rounded-none"
                    >
                      <CaretRight aria-hidden className="size-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <span aria-hidden className="hidden md:block" />
                    <span aria-hidden className="hidden md:block" />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {total > 0 ? (
        <div
          className="flex items-center justify-between gap-3 text-sm text-muted-foreground"
          data-testid="paginacao-produtos"
        >
          <span className="tabular-nums" data-testid="contagem-produtos">
            {primeiro}–{ultimo} {t("de")} {total}
          </span>
          {total > porPagina ? (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={pagina <= 1 || carregando}
                onClick={() => irPara(busca, pagina - 1)}
                data-testid="pagina-anterior"
              >
                {t("Página anterior")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={ultimo >= total || carregando}
                onClick={() => irPara(busca, pagina + 1)}
                data-testid="proxima-pagina"
              >
                {t("Próxima página")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* O formulário de produto novo: gaveta à direita, folha no celular. */}
      <Drawer open={criando && podeEditar} onOpenChange={setCriando}>
        <DrawerContent
          titulo={t("Novo produto")}
          rodape={
            <>
              <Button variant="ghost" onClick={() => setCriando(false)}>
                {t("Cancelar")}
              </Button>
              <Button
                onClick={() => void salvar()}
                carregando={salvando}
                data-testid="salvar-produto"
              >
                {salvando ? t("Salvando…") : t("Salvar produto")}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3 py-2" data-testid="form-produto">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={ROTULO_DO_CAMPO}>
                {t("Código")}
                <Input
                  value={rascunho.codigo}
                  onChange={(e) => setRascunho({ ...rascunho, codigo: e.target.value })}
                  data-testid="produto-codigo"
                />
              </label>
              <label className={ROTULO_DO_CAMPO}>
                {t("Nome")}
                <Input
                  value={rascunho.nome}
                  onChange={(e) => setRascunho({ ...rascunho, nome: e.target.value })}
                  data-testid="produto-nome"
                />
              </label>
              <label className={ROTULO_DO_CAMPO}>
                {t("Marca")}
                <Input
                  value={rascunho.marca}
                  onChange={(e) => setRascunho({ ...rascunho, marca: e.target.value })}
                />
              </label>
              <label className={ROTULO_DO_CAMPO}>
                {t("Categoria")}
                <Input
                  value={rascunho.categoria}
                  onChange={(e) => setRascunho({ ...rascunho, categoria: e.target.value })}
                />
              </label>
              <label className={ROTULO_DO_CAMPO}>
                {t("Preço de venda")}
                <Input
                  value={rascunho.preco}
                  onChange={(e) => setRascunho({ ...rascunho, preco: e.target.value })}
                  placeholder="5.499,00"
                  inputMode="decimal"
                  data-testid="produto-preco"
                />
              </label>
              <label className={ROTULO_DO_CAMPO}>
                <span>
                  {t("Custo")}{" "}
                  <span className="font-normal text-muted-foreground">{t("(opcional)")}</span>
                </span>
                <Input
                  value={rascunho.custo}
                  onChange={(e) => setRascunho({ ...rascunho, custo: e.target.value })}
                  placeholder="4.100,00"
                  inputMode="decimal"
                />
                <span className="text-xs font-normal text-muted-foreground">
                  {t(
                    "Serve para o atendente saber até onde pode negociar. Não aparece para o cliente.",
                  )}
                </span>
              </label>
            </div>

            <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-0">
              <input
                type="checkbox"
                checked={rascunho.controla_estoque}
                onChange={(e) => setRascunho({ ...rascunho, controla_estoque: e.target.checked })}
                className="size-4 rounded-sm accent-accent"
                data-testid="produto-controla-estoque"
              />
              {t("Controlar estoque deste produto")}
            </label>
            {rascunho.controla_estoque ? (
              <label className={cn(ROTULO_DO_CAMPO, "w-32")}>
                {t("Quantidade")}
                <Input
                  value={rascunho.quantidade}
                  onChange={(e) => setRascunho({ ...rascunho, quantidade: e.target.value })}
                  inputMode="numeric"
                />
              </label>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t(
                  "Sem controle de estoque, este produto sempre aparece como disponível para o atendente — é o certo para item sob encomenda ou fracionado.",
                )}
              </p>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      {/* O painel de UM produto: dados e fotos, na mesma gaveta. */}
      <Drawer
        open={podeEditar && produtoAberto !== null}
        onOpenChange={(abrir) => {
          if (!abrir) setAberto(null);
        }}
      >
        {produtoAberto && aberto ? (
          <DrawerContent titulo={produtoAberto.nome} descricao={produtoAberto.codigo}>
            <div className="flex flex-col gap-3 py-2">
              <ControleSegmentado
                rotulo={t("Partes do produto")}
                valor={aberto.parte}
                onMudar={(parte) => setAberto({ id: produtoAberto.id, parte })}
                opcoes={[
                  { id: "dados", rotulo: t("Dados") },
                  { id: "fotos", rotulo: `${t("Fotos")} (${produtoAberto.fotos?.length ?? 0})` },
                ]}
                className="self-start"
              />
              {aberto.parte === "dados" ? (
                <>
                  {/* No celular a linha não mostra o interruptor: ele mora aqui. */}
                  <label className="flex min-h-11 items-center justify-between gap-3 rounded-lg bg-surface-elevated px-3.5 text-sm">
                    {t("IA pode citar")}
                    <Switch
                      checked={produtoAberto.ativo}
                      onCheckedChange={() => void alternarAtivo(produtoAberto)}
                      aria-label={produtoAberto.ativo ? t("Desativar") : t("Reativar")}
                      data-testid="alternar-no-painel"
                    />
                  </label>
                  {/* `key` porque o painel fica na MESMA posição do DOM ao trocar
                      de produto: sem ela o React reaproveita o estado e o
                      formulário abriria preenchido com o produto anterior. */}
                  <EdicaoDoProduto
                    key={produtoAberto.id}
                    produto={produtoAberto}
                    aoFechar={() => setAberto(null)}
                  />
                </>
              ) : (
                <FotosDoProduto produto={produtoAberto} urls={urlsDasFotos} />
              )}
            </div>
          </DrawerContent>
        ) : null}
      </Drawer>
    </div>
  );
}
