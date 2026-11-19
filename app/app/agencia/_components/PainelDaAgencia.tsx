"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setActiveOrg } from "@/app/actions/shell/setActiveOrg";
import { EmptyState } from "@/components/empty/EmptyState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { diaNoFuso } from "@/lib/datas/dia-no-fuso";
import type { EmpresaDaAgencia } from "@/lib/nautilus/agencia/agencia";
import type { ResumoDaCopia } from "@/lib/nautilus/agencia/copiar-modelo";
import { Buildings } from "@/lib/ui/icons";

interface Props {
  agenciaId: string;
  agenciaNome: string;
  empresas: EmpresaDaAgencia[];
  /** Fuso da empresa da sessão: as datas saem iguais no servidor e no navegador. */
  fuso: string;
}

interface Criada {
  id: string;
  nome: string;
  copia: ResumoDaCopia;
  convite: { email: string; enviado: boolean } | null;
}

type Erros = Partial<Record<"nome" | "modelo" | "email" | "geral", string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** O que a cópia levou, numa frase. Só entra o que veio, no singular ou no plural. */
function resumoEmFrase(c: ResumoDaCopia, t: (s: string) => string): string {
  const partes: [number, string, string][] = [
    [c.funis, "funil", "funis"],
    [c.etapas, "etapa", "etapas"],
    [c.agentes, "agente", "agentes"],
    [c.automacoes, "automação", "automações"],
    [c.respostas, "resposta rápida", "respostas rápidas"],
    [c.tiposDeAgenda, "tipo de agenda", "tipos de agenda"],
    [c.etiquetas, "etiqueta", "etiquetas"],
    [c.macros, "macro", "macros"],
  ];
  return (
    partes
      .filter(([n]) => n > 0)
      .map(([n, um, varios]) => `${n} ${t(n === 1 ? um : varios)}`)
      .join(", ") || t("nada (o modelo estava vazio)")
  );
}

export function PainelDaAgencia({ agenciaId, agenciaNome, empresas, fuso }: Props) {
  const t = useT();
  const tag = useTagDeIdioma();
  const router = useRouter();
  const [nome, setNome] = useState("");
  const [modelo, setModelo] = useState(agenciaId);
  const [email, setEmail] = useState("");
  const [erros, setErros] = useState<Erros>({});
  const [criando, setCriando] = useState(false);
  const [criada, setCriada] = useState<Criada | null>(null);
  const [entrando, startEntrar] = useTransition();
  const [qualEntrando, setQualEntrando] = useState<string | null>(null);

  const modelos = [
    { id: agenciaId, nome: `${agenciaNome} (${t("a própria agência")})` },
    ...empresas.map((e) => ({ id: e.id, nome: e.nome })),
  ];

  async function criar(ev: React.FormEvent) {
    ev.preventDefault();
    const novos: Erros = {};
    if (nome.trim().length < 2) novos.nome = t("Escreva o nome da empresa do cliente.");
    if (!modelo) novos.modelo = t("Escolha de qual empresa copiar.");
    if (email.trim() && !EMAIL.test(email.trim())) novos.email = t("Esse e-mail não parece certo.");
    setErros(novos);
    if (Object.keys(novos).length) return;

    setCriando(true);
    setCriada(null);
    try {
      const r = await apiClient.post<{ data: Criada }>(
        "/api/v1/agencia/empresas",
        {
          nome: nome.trim(),
          modelo_id: modelo,
          ...(email.trim() ? { dono_email: email.trim() } : {}),
        },
        { timeoutMs: 60_000 },
      );
      setCriada(r.data);
      setNome("");
      setEmail("");
      toast.success(t("Empresa criada."));
      router.refresh();
    } catch (erro) {
      setErros({
        geral: erro instanceof ApiError ? erro.message : t("Não foi possível criar a empresa."),
      });
    } finally {
      setCriando(false);
    }
  }

  function entrar(id: string) {
    setQualEntrando(id);
    startEntrar(async () => {
      try {
        await apiClient.post(`/api/v1/agencia/empresas/${id}/entrar`, {});
        const troca = await setActiveOrg(id);
        if (!troca.ok) throw new Error(troca.error ?? "forbidden");
        router.push("/app/inicio");
        router.refresh();
      } catch (erro) {
        toast.error(
          erro instanceof ApiError ? erro.message : t("Não foi possível entrar na empresa."),
        );
        setQualEntrando(null);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4 sm:p-5" role="region" aria-labelledby="titulo-nova-empresa">
        <h3 id="titulo-nova-empresa" className="ds-titulo-de-cartao">
          {t("Criar a empresa de um cliente")}
        </h3>
        <p className="mt-1 max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "Os agentes nascem desligados e as automações pausadas, sem número de WhatsApp, sem credencial de IA e sem base de conhecimento. O dono conecta o número e liga o que quiser.",
          )}
        </p>
        <form onSubmit={criar} className="mt-4 grid gap-4 sm:grid-cols-3" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nome-da-empresa">{t("Nome da empresa")}</Label>
            <Input
              id="nome-da-empresa"
              value={nome}
              maxLength={80}
              onChange={(e) => {
                setNome(e.target.value);
                if (erros.nome) setErros((x) => ({ ...x, nome: undefined }));
              }}
              aria-invalid={Boolean(erros.nome)}
              aria-describedby={erros.nome ? "erro-nome" : undefined}
            />
            {erros.nome && (
              <p id="erro-nome" className="text-xs text-error">
                {erros.nome}
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="modelo">{t("Copiar de")}</Label>
            <Select value={modelo} onValueChange={setModelo}>
              <SelectTrigger id="modelo" className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {modelos.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {erros.modelo && <p className="text-xs text-error">{erros.modelo}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email-do-dono">{t("E-mail do dono (opcional)")}</Label>
            <Input
              id="email-do-dono"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (erros.email) setErros((x) => ({ ...x, email: undefined }));
              }}
              aria-invalid={Boolean(erros.email)}
              aria-describedby={erros.email ? "erro-email" : undefined}
            />
            {erros.email && (
              <p id="erro-email" className="text-xs text-error">
                {erros.email}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
            <Button type="submit" disabled={criando}>
              {criando ? t("Criando e copiando…") : t("Criar empresa")}
            </Button>
            {erros.geral && (
              <p role="alert" className="text-sm text-error">
                {erros.geral}
              </p>
            )}
          </div>
        </form>

        {criada && (
          <div className="mt-4 rounded-lg bg-success-bg p-3 text-sm" data-empresa-criada>
            <p className="font-medium">
              {criada.nome}: {t("copiado")} {resumoEmFrase(criada.copia, t)}.
            </p>
            {criada.copia.automacoesParaRevisar.length > 0 && (
              <p className="mt-1">
                {t("Revise antes de ligar, porque apontam para algo que não foi copiado:")}{" "}
                {criada.copia.automacoesParaRevisar.join(", ")}.
              </p>
            )}
            {criada.copia.respostasSemMidia > 0 && (
              <p className="mt-1">
                {criada.copia.respostasSemMidia}{" "}
                {criada.copia.respostasSemMidia === 1
                  ? t("resposta rápida veio sem o arquivo anexado.")
                  : t("respostas rápidas vieram sem o arquivo anexado.")}
              </p>
            )}
            {criada.convite && (
              <p className="mt-1">
                {criada.convite.enviado
                  ? `${t("Convite enviado para")} ${criada.convite.email}.`
                  : `${t("O convite para")} ${criada.convite.email} ${t("não saiu por e-mail. Pegue o link em Equipe, dentro da empresa.")}`}
              </p>
            )}
          </div>
        )}
      </Card>

      <section aria-labelledby="titulo-empresas">
        <h3 id="titulo-empresas" className="ds-titulo-de-cartao px-1">
          {t("Empresas da agência")}{" "}
          <span className="text-muted-foreground">({empresas.length})</span>
        </h3>
        {empresas.length === 0 ? (
          <Card className="mt-3">
            <EmptyState
              icon={Buildings}
              headline="Nenhuma empresa ainda. A primeira nasce pelo formulário acima."
            />
          </Card>
        ) : (
          <ul className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {empresas.map((e) => (
              <li
                key={e.id}
                className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface p-4 shadow-sm sm:p-5"
                data-empresa={e.id}
              >
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold lg:text-sm" title={e.nome}>
                    {e.nome}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("Criada em")} {diaNoFuso(e.criadaEm, tag, fuso)}
                    {e.modeloNome ? ` · ${t("modelo")}: ${e.modeloNome}` : ""}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                  <dt className="text-muted-foreground">{t("Dono")}</dt>
                  <dd>{e.donoEntrou ? t("Entrou") : t("Ainda não entrou")}</dd>
                  <dt className="text-muted-foreground">{t("WhatsApp")}</dt>
                  <dd className={e.whatsappConectado ? "text-success-fg" : ""}>
                    {e.whatsappConectado ? t("Conectado") : t("Não conectado")}
                  </dd>
                  <dt className="text-muted-foreground">{t("Conversas na semana")}</dt>
                  <dd>{e.conversasNaSemana.toLocaleString(tag)}</dd>
                  <dt className="text-muted-foreground">{t("Negócios abertos")}</dt>
                  <dd>{e.negociosAbertos.toLocaleString(tag)}</dd>
                  <dt className="text-muted-foreground">{t("Configuração")}</dt>
                  <dd>
                    {e.configuracao ? `${e.configuracao.feitos} / ${e.configuracao.total}` : "—"}
                  </dd>
                </dl>
                <Button
                  variant="outline"
                  className="self-start"
                  onClick={() => entrar(e.id)}
                  disabled={entrando}
                  aria-label={`${t("Entrar na empresa")} ${e.nome}`}
                >
                  {entrando && qualEntrando === e.id ? t("Entrando…") : t("Entrar na empresa")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
