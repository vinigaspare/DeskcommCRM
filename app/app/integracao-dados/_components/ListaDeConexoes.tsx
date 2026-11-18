"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Card } from "@/components/ui/card";
import {
  conexoesExternasQueryKey,
  removerConexao,
  testarConexao,
  useConexoesExternas,
  type ConexaoExternaRow,
} from "@/hooks/external-db/useConexoesExternas";
import { useT } from "@/hooks/i18n/useT";
import { PencilSimple, Plus, PlugsConnected, Trash } from "@/lib/ui/icons";

import { FormularioDeConexao } from "./FormularioDeConexao";
import { AvisoDoTeste } from "./AvisoDoTeste";

interface Props {
  initialData: ConexaoExternaRow[];
  canWrite: boolean;
}

function EstadoDaConexao({ conexao }: { conexao: ConexaoExternaRow }) {
  const t = useT();
  if (!conexao.enabled) {
    return <Badge variant="secondary">{t("Desativada")}</Badge>;
  }
  if (conexao.last_test_ok === true) {
    return <Badge variant="success">{t("Conectada")}</Badge>;
  }
  if (conexao.last_test_ok === false) {
    return <Badge variant="error">{t("Falha no último teste")}</Badge>;
  }
  return <Badge variant="outline">{t("Não testada")}</Badge>;
}

function ResumoDasFontes({ conexao, canWrite }: { conexao: ConexaoExternaRow; canWrite: boolean }) {
  const t = useT();
  if (conexao.source_mode === "all") {
    return <p className="text-xs text-muted-foreground">{t("Tudo liberado")}</p>;
  }
  if (conexao.sources_count === 0) {
    return (
      <p className="text-xs text-warning-fg">
        {t("O assistente ainda não enxerga nada deste banco.")}{" "}
        {canWrite && (
          <Link href={`/app/integracao-dados/${conexao.id}?fontes=1`} className="underline">
            {t("Escolher o que ele pode ler")}
          </Link>
        )}
      </p>
    );
  }
  return (
    <p className="text-xs text-muted-foreground">
      {conexao.sources_count === 1 ? t("1 tabela liberada") : `${conexao.sources_count} ${t("tabelas liberadas")}`}
    </p>
  );
}

export function ListaDeConexoes({ initialData, canWrite }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const router = useRouter();
  const { data } = useConexoesExternas({ initialData });
  const [formAberto, setFormAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<ConexaoExternaRow | null>(null);
  const [paraRemover, setParaRemover] = useState<ConexaoExternaRow | null>(null);
  const [testando, setTestando] = useState<string | null>(null);

  const conexoes = data ?? [];

  async function testar(conexao: ConexaoExternaRow) {
    setTestando(conexao.id);
    try {
      const resultado = await testarConexao(conexao.id);
      if (resultado.ok) {
        toast.success(t("Conexão bem-sucedida."));
        if (resultado.aviso) {
          toast.warning(t("O teste passou, mas há um aviso sobre o usuário deste banco. Veja no cartão da conexão."));
        }
        if (canWrite && conexao.source_mode === "list" && conexao.sources_count === 0) {
          // Conexão nova que acabou de passar no teste: o passo que falta é escolher o que o assistente lê.
          router.push(`/app/integracao-dados/${conexao.id}?fontes=1`);
        }
      } else {
        toast.error(resultado.erro ? t(resultado.erro) : t("Não foi possível conectar."));
      }
      await qc.invalidateQueries({ queryKey: conexoesExternasQueryKey });
    } catch (err) {
      showApiError(err);
    } finally {
      setTestando(null);
    }
  }

  async function remover() {
    if (!paraRemover) return;
    try {
      await removerConexao(paraRemover.id);
      toast.success(t("Conexão removida."));
      await qc.invalidateQueries({ queryKey: conexoesExternasQueryKey });
    } catch (err) {
      showApiError(err);
    } finally {
      setParaRemover(null);
    }
  }

  function abrirNova() {
    setEmEdicao(null);
    setFormAberto(true);
  }

  function abrirEdicao(conexao: ConexaoExternaRow) {
    setEmEdicao(conexao);
    setFormAberto(true);
  }

  // O botão principal mora no cabeçalho da casca, com ou sem conexão na lista.
  const botaoPrincipal = canWrite ? (
    <NoCabecalho>
      <Button onClick={abrirNova}>
        <Plus aria-hidden />
        {t("Nova conexão")}
      </Button>
    </NoCabecalho>
  ) : null;

  if (conexoes.length === 0) {
    return (
      <>
        {botaoPrincipal}
        <Card>
          <EmptyState
            icon={PlugsConnected}
            headline="Nenhum banco externo conectado ainda"
            subcopy="Quando o seu outro sistema guarda os dados num banco PostgreSQL ou MySQL, conecte-o aqui e o agente passa a responder com esses dados — pedido, assinatura, matrícula, saldo."
            primary={canWrite ? { label: t("Conectar banco de dados"), onClick: abrirNova } : undefined}
          />
        </Card>

        {formAberto && (
          <FormularioDeConexao open onOpenChange={setFormAberto} conexao={emEdicao} />
        )}
      </>
    );
  }

  return (
    <>
      {botaoPrincipal}
      <h3 className="px-1 text-[13px] font-medium text-muted-foreground">
        {conexoes.length === 1 ? t("1 conexão") : `${conexoes.length} ${t("conexões")}`}
      </h3>

      <div className="flex flex-col gap-3">
        {conexoes.map((conexao) => (
          <Card
            key={conexao.id}
            data-conexao={conexao.id}
            className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/app/integracao-dados/${conexao.id}`}
                  className="ds-titulo-de-cartao min-w-0 truncate hover:underline"
                >
                  {conexao.label}
                </Link>
                <EstadoDaConexao conexao={conexao} />
                <Badge variant="outline">{conexao.db_type === "mysql" ? "MySQL" : "PostgreSQL"}</Badge>
              </div>
              <p className="truncate text-sm text-muted-foreground">
                {conexao.host}:{conexao.port}/{conexao.database_name} · {conexao.username}
              </p>
              {conexao.last_test_ok === false && conexao.last_test_error && (
                <p className="truncate text-xs text-destructive">{conexao.last_test_error}</p>
              )}
              <AvisoDoTeste aviso={conexao.last_test_aviso} />
              <ResumoDasFontes conexao={conexao} canWrite={canWrite} />
              {!conexao.customer_key_column && (
                <p className="text-xs text-warning-fg">
                  {t(
                    "Nas conversas, o assistente não consulta este banco enquanto você não escolher, em Editar, a coluna que identifica o cliente.",
                  )}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href={`/app/integracao-dados/${conexao.id}`}>{t("Explorar")}</Link>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={testando === conexao.id}
                onClick={() => testar(conexao)}
              >
                {testando === conexao.id ? t("Testando…") : t("Testar")}
              </Button>
              {canWrite && (
                <>
                  <Button variant="ghost" size="icon" aria-label={t("Editar")} onClick={() => abrirEdicao(conexao)}>
                    <PencilSimple size={16} aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("Remover")}
                    onClick={() => setParaRemover(conexao)}
                  >
                    <Trash size={16} aria-hidden />
                  </Button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      {formAberto && <FormularioDeConexao open onOpenChange={setFormAberto} conexao={emEdicao} />}

      <AlertDialog open={paraRemover !== null} onOpenChange={(aberto) => !aberto && setParaRemover(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Remover esta conexão?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "A senha guardada é apagada e o agente deixa de enxergar esse banco. O banco de origem não é tocado — só a conexão daqui.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={remover}>{t("Remover")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
