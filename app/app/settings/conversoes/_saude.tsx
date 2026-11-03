/**
 * Aba "Saúde do envio" de Configurações › Conversões (Nautilus 5.10).
 *
 * Por plataforma, nos últimos 7 dias: quantos eventos foram aceitos, quantos
 * voltaram recusados e por quê, o último envio que deu certo e a cobertura dos
 * identificadores (o que sobe a qualidade do casamento). A Meta ainda devolve a
 * nota dela quando calcula (só para eventos do site). Componente de servidor:
 * não tem interação, só leitura.
 */
import type { NotaDoEvento } from "@/lib/plataformas-de-anuncio/meta/qualidade";
import {
  NOME_DA_PLATAFORMA,
  type GrupoDeIdentificador,
  type SaudeDaPlataforma,
} from "@/lib/conversoes/saude";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { tagDeIdioma } from "@/lib/i18n/datas";

export function SaudeDoEnvio({
  saude,
  notaDaMeta,
  metaConectada,
  idioma,
  agora,
}: {
  saude: SaudeDaPlataforma[];
  /** `null` = não deu para ler; lista vazia = a Meta não calculou. */
  notaDaMeta: NotaDoEvento[] | null;
  /** Há conexão de conversões da Meta: sem ela, não há nota para ler. */
  metaConectada: boolean;
  idioma: Idioma;
  /** O instante da leitura, em ms: vem de quem lê, para o desenho não depender do relógio. */
  agora: number;
}) {
  const t = (texto: string) => traduzir(texto, idioma);
  const rotuloDoGrupo: Record<GrupoDeIdentificador, string> = {
    clique: t("Clique do anúncio"),
    telefone: t("Telefone"),
    email: t("E-mail"),
    nome: t("Nome"),
    navegador: t("IP e navegador"),
  };
  // Relativo ("há 3 horas"), e não data e hora: o servidor roda em UTC, e a
  // hora crua mostraria o fuso errado para quem lê.
  const relativo = new Intl.RelativeTimeFormat(tagDeIdioma(idioma), { numeric: "auto" });
  const quando = (iso: string | null) => {
    if (!iso) return t("Nunca");
    const minutos = Math.round((Date.parse(iso) - agora) / 60_000);
    if (Math.abs(minutos) < 60) return relativo.format(minutos, "minute");
    const horas = Math.round(minutos / 60);
    if (Math.abs(horas) < 48) return relativo.format(horas, "hour");
    return relativo.format(Math.round(horas / 24), "day");
  };

  return (
    <section className="flex max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text">{t("Saúde do envio")}</h2>
        <p className="text-sm text-text-muted">
          {t(
            "Os últimos 7 dias de eventos mandados para cada plataforma. Quando o token cai ou a recusa passa de 30%, um aviso aparece no sino.",
          )}
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        {saude.map((p) => {
          const tentativas = p.enviados + p.recusados;
          const taxa = tentativas > 0 ? Math.round((p.recusados / tentativas) * 100) : null;
          return (
            <article key={p.plataforma} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5">
              <header className="flex items-baseline justify-between gap-2">
                <h3 className="text-base font-semibold text-text">{NOME_DA_PLATAFORMA[p.plataforma]}</h3>
                {taxa !== null && taxa >= 30 ? (
                  <span className="rounded-full bg-error-bg px-2 py-0.5 text-xs font-medium text-error-fg">
                    {t("Recusa alta")}
                  </span>
                ) : tentativas > 0 ? (
                  <span className="rounded-full bg-success-bg px-2 py-0.5 text-xs font-medium text-success-fg">
                    {t("Funcionando")}
                  </span>
                ) : (
                  <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-xs text-text-muted">
                    {t("Sem envios")}
                  </span>
                )}
              </header>

              <dl className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md bg-surface-elevated p-2">
                  <dt className="text-xs text-text-muted">{t("Aceitos")}</dt>
                  <dd className="text-xl font-semibold text-text tabular-nums">{p.enviados}</dd>
                </div>
                <div className="rounded-md bg-surface-elevated p-2">
                  <dt className="text-xs text-text-muted">{t("Recusados")}</dt>
                  <dd className="text-xl font-semibold text-text tabular-nums">{p.recusados}</dd>
                </div>
                <div className="rounded-md bg-surface-elevated p-2">
                  <dt className="text-xs text-text-muted">{t("Pendentes")}</dt>
                  <dd className="text-xl font-semibold text-text tabular-nums">{p.pendentes}</dd>
                </div>
              </dl>

              <p className="text-sm text-text-muted">
                {t("Último aceito")}: <span className="text-text">{quando(p.ultimoSucesso)}</span>
              </p>

              <div className="flex flex-col gap-2">
                <h4 className="text-sm font-medium text-text">{t("O que foi junto nos eventos aceitos")}</h4>
                {(Object.keys(rotuloDoGrupo) as GrupoDeIdentificador[]).map((g) => {
                  const pct = p.cobertura[g];
                  return (
                    <div key={g} className="flex items-center gap-2 text-xs">
                      <span className="w-32 shrink-0 text-text-muted">{rotuloDoGrupo[g]}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-elevated">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${pct ?? 0}%` }} />
                      </div>
                      <span className="w-10 text-right text-text tabular-nums">{pct === null ? "—" : `${pct}%`}</span>
                    </div>
                  );
                })}
              </div>

              {p.plataforma === "meta_ads" ? (
                <div className="flex flex-col gap-1 text-sm">
                  <h4 className="font-medium text-text">{t("Nota de qualidade da Meta")}</h4>
                  {!metaConectada ? (
                    <p className="text-text-muted">{t("Conecte a Meta na aba Configuração para ver a nota.")}</p>
                  ) : notaDaMeta === null ? (
                    <p className="text-text-muted">{t("Não deu para ler a nota agora.")}</p>
                  ) : notaDaMeta.length === 0 ? (
                    <p className="text-text-muted">
                      {t("A Meta só dá nota para eventos do site. Para os eventos do CRM, vale a cobertura acima.")}
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-0.5">
                      {notaDaMeta.map((n) => (
                        <li key={n.evento} className="flex justify-between">
                          <span className="text-text-muted">{n.evento}</span>
                          <span className="font-medium text-text tabular-nums">{n.nota} / 10</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              {p.motivos.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <h4 className="text-sm font-medium text-text">{t("Por que recusou")}</h4>
                  <ul className="flex flex-col gap-1 text-xs">
                    {p.motivos.map((m) => (
                      <li key={m.texto} className="flex justify-between gap-2 rounded-md border border-border p-2">
                        <span className="break-words text-text">{m.texto}</span>
                        <span className="shrink-0 text-text-muted tabular-nums">{m.vezes}×</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
