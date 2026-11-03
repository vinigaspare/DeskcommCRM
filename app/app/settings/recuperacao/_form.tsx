"use client";
/**
 * O formulário da recuperação de negócio perdido (Nautilus 6.3).
 *
 * Lê e grava por `/api/v1/settings/recuperacao`: os domínios de e-mail só são
 * legíveis pela service role, então a tela não lê o banco direto. A régua de
 * validação é a MESMA do PATCH (`recuperacaoSchema`); conferir aqui antes do
 * clique só serve para dizer à pessoa o que corrigir sem ida ao servidor.
 */
import Link from "next/link";
import { useState, useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import {
  CANAIS_DA_RECUPERACAO,
  PASSOS_PADRAO,
  recuperacaoSchema,
  type CanalDaRecuperacao,
  type ConfigDaRecuperacao,
} from "@/lib/recuperacao/config";
import { Plus, Trash } from "@/lib/ui/icons";

interface RespostaDaRecuperacao {
  config: ConfigDaRecuperacao;
  dominios_verificados: { id: string; dominio: string }[];
}

/** O passo como a tela o edita: o motivo do momento é sempre texto (vazio = sem). */
interface PassoNaTela {
  chave: number;
  dia: string;
  canal: CanalDaRecuperacao;
  texto: string;
  motivo_do_momento: string;
}

interface FormNaTela {
  ligada: boolean;
  passos: PassoNaTela[];
  dominio_id: string;
  remetente: string;
  nome: string;
  assunto: string;
}

const CHAVE = ["settings-recuperacao"] as const;
const SEM_DOMINIO = "__nenhum__";
const MAX_PASSOS = 30;

const ROTULO_DO_CANAL: Record<CanalDaRecuperacao, string> = {
  whatsapp: "WhatsApp",
  email: "E-mail",
  ligacao: "Ligação (pela IA ou tarefa para a equipe)",
};

let proximaChave = 1;
const novaChave = () => proximaChave++;

function paraTela(c: ConfigDaRecuperacao): FormNaTela {
  return {
    ligada: c.ligada,
    passos: c.passos.map((p) => ({
      chave: novaChave(),
      dia: String(p.dia),
      canal: p.canal,
      texto: p.texto,
      motivo_do_momento: p.motivo_do_momento ?? "",
    })),
    dominio_id: c.email.dominio_id ?? SEM_DOMINIO,
    remetente: c.email.remetente ?? "",
    nome: c.email.nome ?? "",
    assunto: c.email.assunto ?? "",
  };
}

function paraApi(f: FormNaTela) {
  const vazioViraNulo = (s: string) => (s.trim() === "" ? null : s.trim());
  return {
    ligada: f.ligada,
    passos: f.passos.map((p) => ({
      dia: Number(p.dia),
      canal: p.canal,
      texto: p.texto.trim(),
      ...(p.motivo_do_momento.trim() ? { motivo_do_momento: p.motivo_do_momento.trim() } : {}),
    })),
    email: {
      dominio_id: f.dominio_id === SEM_DOMINIO ? null : f.dominio_id,
      remetente: vazioViraNulo(f.remetente),
      nome: vazioViraNulo(f.nome),
      assunto: vazioViraNulo(f.assunto),
    },
  };
}

const PROBLEMAS = {
  dia: "Cada passo precisa de um dia entre 1 e 365.",
  ordem: "Os dias dos passos têm de crescer.",
  texto: "Todo passo precisa de um texto.",
  remetente: "O remetente aceita só letras, números, ponto, hífen e sublinhado.",
} as const;

/** O primeiro problema do formulário; `null` quando dá para salvar. */
function problemaDoFormulario(f: FormNaTela): keyof typeof PROBLEMAS | null {
  for (const [i, p] of f.passos.entries()) {
    const dia = Number(p.dia);
    if (!Number.isInteger(dia) || dia < 1 || dia > 365) return "dia";
    if (i > 0 && dia <= Number(f.passos[i - 1]!.dia)) return "ordem";
    if (!p.texto.trim()) return "texto";
  }
  if (f.remetente.trim() && !/^[a-z0-9._-]{1,64}$/i.test(f.remetente.trim())) return "remetente";
  return null;
}

export function FormularioDaRecuperacao() {
  const t = useT();
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiClient.get<{ data: RespostaDaRecuperacao }>("/api/v1/settings/recuperacao"),
    select: (r) => r.data,
  });

  if (q.isError) {
    return (
      <p role="alert" className="max-w-3xl rounded-md border border-error/40 p-4 text-sm text-error-fg">
        {t("Não consegui ler a configuração agora. Recarregue a página; se continuar, avise quem cuida da instalação.")}
      </p>
    );
  }
  if (!q.data) {
    return (
      <EsqueletoDeAjuste
        semCabecalho
        className="max-w-3xl"
        blocos={[{ tipo: "formulario", campos: 1 }, { tipo: "lista", linhas: 4 }, { tipo: "formulario", campos: 4 }]}
      />
    );
  }
  return <EditorDaRecuperacao dados={q.data} />;
}

/** Monta uma vez com o que o servidor devolveu; a releitura depois de salvar não apaga o que se digita. */
function EditorDaRecuperacao({ dados }: { dados: RespostaDaRecuperacao }) {
  const t = useT();
  const qc = useQueryClient();
  const [form, setForm] = useState<FormNaTela>(() => paraTela(dados.config));
  const [salvo, setSalvo] = useState<string>(() => JSON.stringify(paraApi(paraTela(dados.config))));
  const [isPending, startTransition] = useTransition();

  const dominios = dados.dominios_verificados;
  const sujo = JSON.stringify(paraApi(form)) !== salvo;
  const problema = problemaDoFormulario(form);
  const temPassoPorEmail = form.passos.some((p) => p.canal === "email");
  const dominioEscolhido = dominios.find((d) => d.id === form.dominio_id) ?? null;
  const ultimoDia = Number(form.passos[form.passos.length - 1]?.dia ?? 0);
  const podeAdicionar = form.passos.length < MAX_PASSOS && ultimoDia < 365;

  const mudar = (patch: Partial<FormNaTela>) => setForm((f) => ({ ...f, ...patch }));
  const mudarPasso = (chave: number, patch: Partial<PassoNaTela>) =>
    setForm((f) => ({ ...f, passos: f.passos.map((p) => (p.chave === chave ? { ...p, ...patch } : p)) }));

  function adicionarPasso() {
    const base = form.passos[form.passos.length - 1];
    mudar({
      passos: [
        ...form.passos,
        {
          chave: novaChave(),
          dia: String(Math.min(365, (Number(base?.dia) || 0) + 15)),
          canal: base?.canal ?? "whatsapp",
          texto: base?.texto ?? PASSOS_PADRAO[0]!.texto,
          motivo_do_momento: "",
        },
      ],
    });
  }

  function restaurarPadrao() {
    mudar({
      passos: PASSOS_PADRAO.map((p) => ({
        chave: novaChave(),
        dia: String(p.dia),
        canal: p.canal,
        texto: p.texto,
        motivo_do_momento: "",
      })),
    });
  }

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (problema) {
      toast.error(t(PROBLEMAS[problema]));
      return;
    }
    const corpo = paraApi(form);
    if (!recuperacaoSchema.safeParse(corpo).success) {
      toast.error(t("Confira os campos."));
      return;
    }
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/recuperacao", corpo);
        setSalvo(JSON.stringify(corpo));
        await qc.invalidateQueries({ queryKey: CHAVE });
        toast.success(t("Recuperação salva."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex max-w-3xl flex-col gap-4" data-testid="form-recuperacao">
      <Card className="p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="recuperacao-ligada">{t("Recuperar negócios perdidos")}</Label>
            <p className="text-xs text-muted-foreground">
              {t(
                "Desligada, nenhum passo sai. Ligada, vale para os negócios perdidos a partir de agora, cada um com a sua própria contagem de dias.",
              )}
            </p>
          </div>
          <Switch
            id="recuperacao-ligada"
            checked={form.ligada}
            disabled={isPending}
            onCheckedChange={(v) => mudar({ ligada: v })}
          />
        </div>
      </Card>

      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{t("Passos")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("O dia conta a partir da perda. Use {nome} para o primeiro nome do cliente e {motivo_do_momento} para o motivo do passo, como uma promoção ou novidade.")}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={restaurarPadrao}>
            {t("Restaurar o padrão")}
          </Button>
        </div>

        <ol className="flex flex-col gap-3">
          {form.passos.map((p, i) => (
            <li key={p.chave} className="space-y-3 rounded-md border border-border p-3" data-testid="passo-recuperacao">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-24 space-y-1">
                  <Label htmlFor={`passo-dia-${p.chave}`}>{t("Dia")}</Label>
                  <Input
                    id={`passo-dia-${p.chave}`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    value={p.dia}
                    disabled={isPending}
                    onChange={(e) => mudarPasso(p.chave, { dia: e.target.value })}
                  />
                </div>
                <div className="min-w-48 flex-1 space-y-1">
                  <Label htmlFor={`passo-canal-${p.chave}`}>{t("Canal")}</Label>
                  <Select
                    value={p.canal}
                    disabled={isPending}
                    onValueChange={(v) => mudarPasso(p.chave, { canal: v as CanalDaRecuperacao })}
                  >
                    <SelectTrigger id={`passo-canal-${p.chave}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CANAIS_DA_RECUPERACAO.map((c) => (
                        <SelectItem key={c} value={c}>
                          {t(ROTULO_DO_CANAL[c])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isPending || form.passos.length <= 1}
                  onClick={() => mudar({ passos: form.passos.filter((x) => x.chave !== p.chave) })}
                  aria-label={`${t("Remover passo")} ${i + 1}`}
                >
                  <Trash size={16} aria-hidden />
                  {t("Remover")}
                </Button>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`passo-texto-${p.chave}`}>{t("Texto")}</Label>
                <Textarea
                  id={`passo-texto-${p.chave}`}
                  rows={3}
                  maxLength={1000}
                  value={p.texto}
                  disabled={isPending}
                  onChange={(e) => mudarPasso(p.chave, { texto: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`passo-motivo-${p.chave}`}>{t("Motivo do momento (opcional)")}</Label>
                <Input
                  id={`passo-motivo-${p.chave}`}
                  maxLength={300}
                  value={p.motivo_do_momento}
                  disabled={isPending}
                  placeholder={t("Ex.: Estamos com 15% de desconto neste mês.")}
                  onChange={(e) => mudarPasso(p.chave, { motivo_do_momento: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  {t("Entra no lugar de {motivo_do_momento}. Vazio, o trecho some do texto.")}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <Button type="button" variant="outline" size="sm" disabled={isPending || !podeAdicionar} onClick={adicionarPasso}>
          <Plus size={16} aria-hidden />
          {t("Adicionar passo")}
        </Button>
      </Card>

      <Card className="space-y-4 p-4">
        <div>
          <h2 className="text-sm font-semibold">{t("Remetente do e-mail")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("É por e-mail que a recuperação fala com quem nunca conversou com a empresa pelo WhatsApp.")}
          </p>
        </div>

        {dominios.length === 0 ? (
          <p className="rounded-md bg-warning-bg p-3 text-xs text-warning-fg" data-testid="recuperacao-sem-dominio">
            {t("A empresa ainda não tem domínio de e-mail verificado, então nenhum e-mail da recuperação sai.")}{" "}
            <Link href="/app/campaigns/settings" className="underline underline-offset-2">
              {t("Verificar um domínio em Campanhas, Configuração")}
            </Link>
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="recuperacao-dominio">{t("Domínio")}</Label>
              <Select value={form.dominio_id} disabled={isPending} onValueChange={(v) => mudar({ dominio_id: v })}>
                <SelectTrigger id="recuperacao-dominio">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SEM_DOMINIO}>{t("Sem e-mail")}</SelectItem>
                  {dominios.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.dominio}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="recuperacao-remetente">{t("Endereço do remetente")}</Label>
              <div className="flex items-center gap-1">
                <Input
                  id="recuperacao-remetente"
                  value={form.remetente}
                  maxLength={64}
                  placeholder="contato"
                  disabled={isPending || !dominioEscolhido}
                  onChange={(e) => mudar({ remetente: e.target.value })}
                />
                <span className="shrink-0 text-sm text-muted-foreground">@{dominioEscolhido?.dominio ?? "…"}</span>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="recuperacao-nome">{t("Nome de quem envia")}</Label>
              <Input
                id="recuperacao-nome"
                value={form.nome}
                maxLength={80}
                disabled={isPending || !dominioEscolhido}
                onChange={(e) => mudar({ nome: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="recuperacao-assunto">{t("Assunto")}</Label>
              <Input
                id="recuperacao-assunto"
                value={form.assunto}
                maxLength={150}
                disabled={isPending || !dominioEscolhido}
                onChange={(e) => mudar({ assunto: e.target.value })}
              />
            </div>
          </div>
        )}

        {temPassoPorEmail && !dominioEscolhido ? (
          <p className="text-xs text-warning-fg">
            {t("Há passo por e-mail, mas nenhum domínio escolhido. Esses passos não saem até um remetente ser escolhido aqui.")}
          </p>
        ) : null}
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isPending || !sujo}>
          {isPending ? t("Salvando…") : t("Salvar recuperação")}
        </Button>
        {sujo ? <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span> : null}
        {sujo && problema ? <span className="text-xs text-error-fg">{t(PROBLEMAS[problema])}</span> : null}
      </div>
    </form>
  );
}
