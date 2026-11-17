"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { ApiSuccess } from "@/lib/api/wrappers";
import { rotuloDaVariavel } from "@/lib/propostas/documento/rotulos-das-variaveis";
import { CHAVE_DO_MODELO_IMPORTADO } from "../_client";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { FORMA_DO_AJUSTE } from "@/lib/nautilus/esqueletos-de-ajuste";
import { MolduraDePropostas } from "../../_moldura";

interface Secao { id: string; title: string; body: string; required: boolean; conditional: boolean }
interface Modelo { nome: string; descricao: string | null; sections: Secao[]; sectionOrder: string[]; origem?: string }

const VARIAVEL = /\{\{([a-zA-Z0-9_.]+)\}\}/g;

/** Variável que o sistema preenche sozinho — nunca é pergunta ao cliente. */
function ehCalculadaPeloSistema(caminho: string): boolean {
  return (
    caminho.startsWith("investment.") ||
    caminho.startsWith("commercial_terms.") ||
    caminho.startsWith("approval.") ||
    caminho === "client.name" ||
    caminho === "client.company_or_name"
  );
}

function idLivre(secoes: Secao[]): string {
  let n = secoes.length + 1;
  while (secoes.some((s) => s.id === `secao_${n}`)) n++;
  return `secao_${n}`;
}

export function EditorDeModelo({ slug }: { slug: string }) {
  const t = useT();
  const router = useRouter();
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [erros, setErros] = useState<Array<{ campo: string; mensagem: string }>>([]);
  const [ocupado, setOcupado] = useState(false);
  const importado = slug === "novo";

  useEffect(() => {
    if (importado) {
      try {
        const bruto = window.sessionStorage.getItem(CHAVE_DO_MODELO_IMPORTADO);
        if (bruto) {
          const m = JSON.parse(bruto) as Modelo;
          setModelo({ ...m, descricao: m.descricao ?? null, sections: m.sections.map((s) => ({ ...s })), sectionOrder: m.sectionOrder });
          return;
        }
      } catch {
        /* sem armazenamento: cai no aviso abaixo */
      }
      setModelo({ nome: "", descricao: null, sections: [], sectionOrder: [] });
      return;
    }
    const controller = new AbortController();
    apiClient
      .get<ApiSuccess<Modelo>>(`/api/v1/settings/proposal-templates/${slug}`, { signal: controller.signal })
      .then((res) => !controller.signal.aborted && setModelo(res.data))
      .catch((e: unknown) => !controller.signal.aborted && showApiError(e));
    return () => controller.abort();
  }, [slug, importado]);

  const variaveisUsadas = useMemo(() => {
    const achadas = new Set<string>();
    for (const s of modelo?.sections ?? []) for (const m of s.body.matchAll(VARIAVEL)) achadas.add(m[1]!);
    return [...achadas];
  }, [modelo]);

  /**
   * C4 — o que o sistema calcula sozinho não é pergunta ao cliente: sai do
   * quadro "Este modelo vai pedir ao cliente:". O resto (briefing, prazo,
   * itens, contato) é o que a IA vai precisar perguntar.
   */
  const pedidasAoCliente = useMemo(
    () => variaveisUsadas.filter((v) => !ehCalculadaPeloSistema(v)),
    [variaveisUsadas],
  );

  if (!modelo) {
    return (
      <EsqueletoDeAjuste
        className="mx-auto w-full max-w-5xl"
        blocos={FORMA_DO_AJUSTE["/app/settings/tenant/proposals/modelos/[slug]"]}
      />
    );
  }
  const somenteLeitura = modelo.origem === "plataforma";

  const mudarSecao = (i: number, patch: Partial<Secao>) =>
    setModelo((m) => m && { ...m, sections: m.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const mover = (i: number, delta: -1 | 1) =>
    setModelo((m) => {
      if (!m) return m;
      const j = i + delta;
      if (j < 0 || j >= m.sections.length) return m;
      const s = [...m.sections];
      [s[i], s[j]] = [s[j]!, s[i]!];
      return { ...m, sections: s };
    });

  async function salvar() {
    if (!modelo) return;
    setOcupado(true);
    setErros([]);
    const corpo = {
      nome: modelo.nome,
      descricao: modelo.descricao,
      sections: modelo.sections,
      section_order: modelo.sections.map((s) => s.id),
    };
    try {
      if (importado) {
        await apiClient.post<ApiSuccess<{ slug: string }>>("/api/v1/settings/proposal-templates", { acao: "novo", ...corpo });
        try { window.sessionStorage.removeItem(CHAVE_DO_MODELO_IMPORTADO); } catch { /* ignore */ }
        router.push(`/app/settings/tenant/proposals/modelos?salvo=${encodeURIComponent(modelo.nome)}`);
      } else {
        await apiClient.patch(`/api/v1/settings/proposal-templates/${slug}`, corpo);
        router.push(`/app/settings/tenant/proposals/modelos?salvo=${encodeURIComponent(modelo.nome)}`);
      }
    } catch (e) {
      const detalhes = (e as { details?: { erros?: Array<{ campo: string; mensagem: string }> } }).details;
      if (detalhes?.erros) setErros(detalhes.erros);
      showApiError(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <MolduraDePropostas atual="modelos" largura="larga">
      {/* Um salvar só para o modelo inteiro: vai no cabeçalho da casca. Modelo da plataforma só se lê. */}
      {!somenteLeitura ? (
        <NoCabecalho>
          <Button onClick={salvar} disabled={ocupado}>
            {ocupado ? t("Salvando…") : t("Salvar modelo")}
          </Button>
        </NoCabecalho>
      ) : null}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {importado && modelo.sections.length === 0 ? (
            <p role="alert" className="rounded-xl bg-warning-bg p-3 text-sm text-warning-fg">{t("O modelo importado não está mais disponível. Envie o arquivo de novo.")}</p>
          ) : null}
          {somenteLeitura ? (
            <p className="text-sm text-muted-foreground">{t("Este é um modelo da plataforma. Personalize-o na lista para editar.")}</p>
          ) : null}

          <Card className="flex flex-col gap-4 p-4 sm:p-5">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">{t("Nome do modelo")}</span>
              <Input value={modelo.nome} disabled={somenteLeitura} onChange={(e) => setModelo({ ...modelo, nome: e.target.value })} />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">{t("Para que serve (opcional)")}</span>
              <Input value={modelo.descricao ?? ""} disabled={somenteLeitura} onChange={(e) => setModelo({ ...modelo, descricao: e.target.value || null })} />
            </label>
          </Card>

          {erros.length > 0 ? (
            <ul role="alert" className="rounded-xl bg-error-bg p-3 text-sm text-error-fg">
              {erros.map((e, i) => <li key={i}>{t(e.mensagem)}</li>)}
            </ul>
          ) : null}

          {pedidasAoCliente.length > 1 ? (
            <div className="rounded-xl bg-info-bg p-3 text-sm text-info-fg">
              <p className="font-medium">{t("Este modelo vai pedir ao cliente:")}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {pedidasAoCliente.map((v) => (
                  <li key={v}><code className="text-xs break-all">{`{{${v}}}`}</code> — {t(rotuloDaVariavel(v))}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p role="alert" className="rounded-xl bg-warning-bg p-3 text-sm text-warning-fg">
              {t("Este modelo quase não pede nada ao cliente: a IA não saberá o que perguntar. Troque por {{campo}} o que muda de um projeto para outro.")}
            </p>
          )}

          {modelo.sections.map((s, i) => (
            <Card key={`${s.id}-${i}`} className="flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Input aria-label={t("Título da seção")} value={s.title} disabled={somenteLeitura} onChange={(e) => mudarSecao(i, { title: e.target.value })} className="min-w-0 flex-1 basis-40" />
                {!somenteLeitura ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => mover(i, -1)} aria-label={t("Subir seção")}>↑</Button>
                    <Button size="sm" variant="ghost" onClick={() => mover(i, 1)} aria-label={t("Descer seção")}>↓</Button>
                    <Button size="sm" variant="ghost" onClick={() => setModelo({ ...modelo, sections: modelo.sections.filter((_, j) => j !== i) })}>{t("Remover")}</Button>
                  </>
                ) : null}
              </div>
              <Textarea aria-label={t("Texto da seção")} value={s.body} disabled={somenteLeitura} rows={4} onChange={(e) => mudarSecao(i, { body: e.target.value })} />
              <div className="flex flex-wrap gap-x-4 text-sm">
                <label className="flex min-h-11 items-center gap-2 lg:min-h-8">
                  <Checkbox checked={s.required} disabled={somenteLeitura} onChange={(e) => mudarSecao(i, { required: e.target.checked, conditional: e.target.checked ? false : s.conditional })} />
                  {t("Obrigatória")}
                </label>
                <label className="flex min-h-11 items-center gap-2 lg:min-h-8">
                  <Checkbox checked={s.conditional} disabled={somenteLeitura} onChange={(e) => mudarSecao(i, { conditional: e.target.checked, required: e.target.checked ? false : s.required })} />
                  {t("Só aparece se tiver dado")}
                </label>
              </div>
            </Card>
          ))}

          {!somenteLeitura ? (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setModelo({ ...modelo, sections: [...modelo.sections, { id: idLivre(modelo.sections), title: "", body: "", required: true, conditional: false }] })}>
                {t("+ Seção")}
              </Button>
            </div>
          ) : null}
        </div>

        <Card className="flex min-w-0 flex-col gap-2 p-4 text-sm lg:sticky lg:top-4">
          <h3 className="ds-titulo-de-cartao">{t("Campos usados")}</h3>
          <p className="text-xs text-muted-foreground">{t("Escreva {{campo}} no texto; a proposta troca pelo valor de cada cliente.")}</p>
          <ul className="space-y-1">
            {variaveisUsadas.map((v) => (
              <li key={v}><code className="text-xs break-all">{`{{${v}}}`}</code> — {t(rotuloDaVariavel(v))}</li>
            ))}
          </ul>
        </Card>
      </div>
    </MolduraDePropostas>
  );
}
