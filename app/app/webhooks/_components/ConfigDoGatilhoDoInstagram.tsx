"use client";

/**
 * Nautilus (9915): a configuração dos gatilhos do Instagram, a MESMA no editor
 * em lista (`RuleEditor`) e na caixa do gatilho do designer (`PainelDoGatilho`).
 *
 * Controlada: lê `tela` e `umaVezPorContato` e avisa as mudanças. Quem guarda o
 * estado e monta o `trigger_config` é o pai, pelo `triggerConfigDoInstagram`
 * (`lib/automation/tela-do-gatilho-do-instagram.ts`).
 *
 * Nautilus (9916): no gatilho de clique em botão, escolhe a automação e o
 * botão "continuar fluxo" (de uma DM dela) que disparam esta regra.
 */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { useAutomationRules } from "@/hooks/webhooks/useAutomationRules";
import type { AcaoCrua } from "@/lib/automation/passos";
import {
  GATILHO_DE_BOTAO,
  GATILHO_DE_COMENTARIO,
  ORIGENS_DA_DM,
  type GatilhoDoInstagram,
  type OrigemDaDm,
} from "@/lib/automation/gatilhos-do-instagram";
import { botoesDeFluxo, palavrasDoTexto, type TelaDoInstagram } from "@/lib/automation/tela-do-gatilho-do-instagram";
import { Check } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/** O teto do schema (`configDoComentarioSchema.media_ids`). */
const MAXIMO_DE_POSTS = 20;

export interface PostDoInstagramNaTela {
  id: string;
  legenda: string | null;
  tipo: string | null;
  miniatura: string | null;
  link: string | null;
  publicadoEm: string | null;
}

interface RespostaDosPosts {
  conectado: boolean;
  usuario?: string | null;
  posts: PostDoInstagramNaTela[];
}

/** Mesmo prefixo da tela de Configurações › Instagram: reconectar lá atualiza aqui. */
export const CHAVE_DOS_POSTS = ["canal-instagram", "posts"] as const;

export const ROTULO_DA_ORIGEM: Record<OrigemDaDm, string> = {
  qualquer: "Qualquer DM",
  resposta_story: "Resposta a story",
  mencao_story: "Menção em story",
};

function resumoDaLegenda(legenda: string | null): string {
  const texto = (legenda ?? "").replace(/\s+/g, " ").trim();
  return texto.length > 60 ? `${texto.slice(0, 60)}…` : texto;
}

function SeletorDePosts({ escolhidos, onChange }: { escolhidos: string[]; onChange: (ids: string[]) => void }) {
  const t = useT();
  const { data, isLoading, error } = useQuery({
    queryKey: CHAVE_DOS_POSTS,
    queryFn: async () => (await apiClient.get<{ data: RespostaDosPosts }>("/api/v1/canal-instagram/posts")).data,
    staleTime: 60_000,
  });
  const posts = data?.posts ?? [];
  const alternar = (id: string) => {
    if (escolhidos.includes(id)) onChange(escolhidos.filter((x) => x !== id));
    else if (escolhidos.length < MAXIMO_DE_POSTS) onChange([...escolhidos, id]);
  };
  // Post escolhido antes e que não está mais entre os recentes: continua na
  // regra, e a tela diz quantos são para a pessoa poder limpar.
  const foraDaLista = escolhidos.filter((id) => !posts.some((p) => p.id === id));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>{t("Posts")}</Label>
        <span className="text-xs text-text-muted">
          {escolhidos.length === 0
            ? t("Qualquer post")
            : `${escolhidos.length} ${escolhidos.length === 1 ? t("post escolhido") : t("posts escolhidos")}`}
        </span>
      </div>
      {isLoading ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-square w-full" />
          ))}
        </div>
      ) : error ? (
        <p role="alert" className="text-xs text-error-fg">
          {error instanceof Error && error.message ? error.message : t("O Instagram não respondeu. Tente de novo em instantes.")}
        </p>
      ) : data && !data.conectado ? (
        <p className="rounded-lg border border-border/60 bg-muted p-3 text-xs text-text-muted">
          {t("Nenhuma conta do Instagram conectada. A regra vale para qualquer post assim que a conta for conectada.")}{" "}
          <Link href="/app/settings/instagram" className="underline">
            {t("Conectar o Instagram")}
          </Link>
        </p>
      ) : posts.length === 0 ? (
        <p className="text-xs text-text-muted">{t("A conta ainda não tem posts. A regra vale para qualquer post.")}</p>
      ) : (
        <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4" data-testid="posts-do-instagram">
          {posts.map((post) => {
            const escolhido = escolhidos.includes(post.id);
            const legenda = resumoDaLegenda(post.legenda);
            return (
              <li key={post.id}>
                <button
                  type="button"
                  onClick={() => alternar(post.id)}
                  aria-pressed={escolhido}
                  title={legenda || t("Post sem legenda")}
                  className={cn(
                    "relative flex w-full flex-col overflow-hidden rounded-lg border text-left",
                    escolhido ? "border-accent ring-2 ring-accent" : "border-border",
                  )}
                >
                  {post.miniatura ? (
                    // eslint-disable-next-line @next/next/no-img-element -- miniatura do CDN da Meta, URL assinada e passageira
                    <img src={post.miniatura} alt="" className="aspect-square w-full object-cover" />
                  ) : (
                    <span className="flex aspect-square w-full items-center justify-center bg-muted text-xs text-text-muted">
                      {post.tipo ?? t("Post")}
                    </span>
                  )}
                  <span className="line-clamp-2 p-1 text-[11px] text-text-muted">{legenda || t("Post sem legenda")}</span>
                  {escolhido ? (
                    <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <Check size={12} aria-hidden />
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {foraDaLista.length > 0 && posts.length > 0 ? (
        <p className="text-xs text-text-muted">
          {`${t("Escolhidos fora dos posts mais recentes, e que continuam valendo")}: ${foraDaLista.length}.`}{" "}
          <button type="button" onClick={() => onChange(escolhidos.filter((id) => !foraDaLista.includes(id)))} className="underline">
            {t("Tirar da regra")}
          </button>
        </p>
      ) : null}
      {escolhidos.length > 0 ? (
        <button type="button" onClick={() => onChange([])} className="text-xs text-text-muted underline">
          {t("Valer para qualquer post")}
        </button>
      ) : null}
      <p className="text-xs text-text-muted">
        {t("Sem post escolhido, qualquer post ou reel da conta dispara.")}
      </p>
    </div>
  );
}

/**
 * A regra que está aberta, com as ações como estão NA TELA (ainda sem salvar).
 * Entra no lugar da versão gravada na lista: um botão recém-criado nela já pode
 * ser escolhido. Regra nova não tem id, e por isso não entra.
 */
export type RegraAtualNaTela = { id: string; name: string; actions: AcaoCrua[] } | null;

function SeletorDeBotao({
  tela,
  regraAtual,
  onTela,
}: {
  tela: TelaDoInstagram;
  regraAtual: RegraAtualNaTela;
  onTela: (tela: TelaDoInstagram) => void;
}) {
  const t = useT();
  const { data, isLoading } = useAutomationRules();
  const gravadas = data?.data ?? [];
  const regras = [
    ...gravadas.map((r) => (regraAtual && r.id === regraAtual.id ? { ...r, ...regraAtual } : r)),
    ...(regraAtual && !gravadas.some((r) => r.id === regraAtual.id) ? [regraAtual] : []),
  ]
    .map((r) => ({ id: r.id, name: r.name, botoes: botoesDeFluxo(r.actions) }))
    .filter((r) => r.botoes.length > 0);
  const escolhida = regras.find((r) => r.id === tela.regra_id);
  const botoes = escolhida?.botoes ?? [];

  if (isLoading) return <Skeleton className="h-20 w-full" />;
  return (
    <div className="space-y-3">
      {regras.length === 0 && !tela.regra_id ? (
        <p className="rounded-lg border border-border/60 bg-muted p-3 text-xs text-text-muted">
          {t(
            "Nenhuma automação tem botão Continuar fluxo ainda. Numa automação, use a ação Mandar DM no Instagram com um botão Continuar fluxo, salve, e escolha o botão aqui.",
          )}
        </p>
      ) : null}
      <div className="space-y-1">
        <Label>{t("Automação")}</Label>
        <Select value={tela.regra_id} onValueChange={(v) => onTela({ ...tela, regra_id: v, botao_id: "" })}>
          <SelectTrigger aria-label={t("Automação")}>
            <SelectValue placeholder={t("Escolha a automação que mandou a DM")} />
          </SelectTrigger>
          <SelectContent>
            {tela.regra_id && !escolhida ? (
              <SelectItem value={tela.regra_id}>{t("Automação removida ou sem botão")}</SelectItem>
            ) : null}
            {regras.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label>{t("Botão")}</Label>
        <Select
          value={tela.botao_id}
          onValueChange={(v) => onTela({ ...tela, botao_id: v })}
          disabled={!tela.regra_id}
        >
          <SelectTrigger aria-label={t("Botão")}>
            <SelectValue placeholder={tela.regra_id ? t("Escolha o botão") : t("Escolha a automação primeiro")} />
          </SelectTrigger>
          <SelectContent>
            {tela.botao_id && !botoes.some((b) => b.id === tela.botao_id) ? (
              <SelectItem value={tela.botao_id}>{t("Botão removido")}</SelectItem>
            ) : null}
            {botoes.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.titulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-text-muted">
          {t("Só aparecem os botões Continuar fluxo. Quem tocar no botão escolhido dispara esta automação.")}
        </p>
      </div>
    </div>
  );
}

export function ConfigDoGatilhoDoInstagram({
  evento,
  tela,
  umaVezPorContato,
  onTela,
  onUmaVezPorContato,
  regraAtual = null,
}: {
  evento: GatilhoDoInstagram;
  tela: TelaDoInstagram;
  umaVezPorContato: boolean;
  onTela: (tela: TelaDoInstagram) => void;
  onUmaVezPorContato: (ligado: boolean) => void;
  regraAtual?: RegraAtualNaTela;
}) {
  const t = useT();
  if (evento === GATILHO_DE_BOTAO) {
    return (
      <div className="space-y-4 rounded-xl bg-surface-elevated p-3" data-testid="config-do-gatilho-do-instagram">
        <SeletorDeBotao tela={tela} regraAtual={regraAtual} onTela={onTela} />
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={umaVezPorContato} onChange={(e) => onUmaVezPorContato(e.target.checked)} />
            {t("Rodar no máximo uma vez por pessoa")}
          </label>
          <p className="text-xs text-text-muted">{t("Ligado, quem tocar no botão de novo não recebe a sequência outra vez.")}</p>
        </div>
      </div>
    );
  }
  const ehComentario = evento === GATILHO_DE_COMENTARIO;
  const idDasPalavras = `palavras-do-instagram-${ehComentario ? "comentario" : "dm"}`;
  const quantasPalavras = palavrasDoTexto(tela.palavras).length;

  return (
    <div className="space-y-4 rounded-xl bg-surface-elevated p-3" data-testid="config-do-gatilho-do-instagram">
      {ehComentario ? (
        <SeletorDePosts escolhidos={tela.posts} onChange={(posts) => onTela({ ...tela, posts })} />
      ) : (
        <div className="space-y-1">
          <Label>{t("Origem da DM")}</Label>
          <Select value={tela.origem} onValueChange={(v) => onTela({ ...tela, origem: v as OrigemDaDm })}>
            <SelectTrigger aria-label={t("Origem da DM")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ORIGENS_DA_DM.map((origem) => (
                <SelectItem key={origem} value={origem}>
                  {t(ROTULO_DA_ORIGEM[origem])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor={idDasPalavras}>{t("Palavras-chave (qualquer uma)")}</Label>
        <Textarea
          id={idDasPalavras}
          rows={3}
          value={tela.palavras}
          onChange={(e) => onTela({ ...tela, palavras: e.target.value })}
          placeholder={t("Uma por linha ou separadas por vírgula")}
        />
        <p className="text-xs text-text-muted">
          {ehComentario
            ? t("Em branco, qualquer comentário dispara. Casa a palavra inteira: \"guia\" não casa \"guiado\".")
            : t("Em branco, qualquer DM dispara. Casa a palavra inteira: \"guia\" não casa \"guiado\".")}
        </p>
        {quantasPalavras > 20 ? (
          <p role="alert" className="text-xs text-error-fg">
            {t("No máximo 20 palavras-chave, cada uma com até 60 caracteres.")}
          </p>
        ) : null}
      </div>

      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={umaVezPorContato} onChange={(e) => onUmaVezPorContato(e.target.checked)} />
          {t("Rodar no máximo uma vez por pessoa")}
        </label>
        <p className="text-xs text-text-muted">
          {ehComentario
            ? t("Ligado, quem comentar de novo (no mesmo post ou em outro) não recebe a sequência outra vez.")
            : t("Ligado, quem mandar outra DM não recebe a sequência outra vez.")}
        </p>
      </div>
    </div>
  );
}
