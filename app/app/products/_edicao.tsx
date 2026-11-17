"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import {
  corpoDaEdicao,
  rascunhoDaEdicao,
  sincronizadoDeOrigem,
  type RascunhoDaEdicao,
} from "@/lib/catalogo/edicao-do-produto";
import type { Produto } from "@/lib/schemas/produtos";

/**
 * O FORMULÁRIO DE EDIÇÃO — o que a tela nunca teve.
 *
 * A tela só deixava criar, importar, desativar e mexer nas fotos; para
 * consertar um preço ou uma descrição era preciso reimportar a planilha, e a
 * planilha de propósito não grava nem `descricao` nem `ativo`. O `PATCH`
 * `/api/v1/products/:id` já aceitava mudança parcial desde o começo — faltava
 * quem o chamasse.
 *
 * As duas decisões têm régua própria, em `lib/catalogo/edicao-do-produto.ts`
 * (teste sem DOM): grava só o que mudou, e `origem` externa abre tudo
 * somente leitura com o aviso de que o lugar de editar é a origem — a próxima
 * sincronização sobrescreveria. Fotos seguem livres pelo botão de sempre: a
 * integração não mexe nelas.
 *
 * Base E: o formulário mora na gaveta do produto (`_client.tsx`), com os campos
 * da fundação. Os `data-testid` são os de sempre.
 */
const ROTULO_DO_CAMPO = "flex flex-col gap-1.5 text-[13px] font-medium text-foreground";

export function EdicaoDoProduto({ produto, aoFechar }: { produto: Produto; aoFechar: () => void }) {
  const t = useT();
  const router = useRouter();
  const [rascunho, setRascunho] = React.useState<RascunhoDaEdicao>(() => rascunhoDaEdicao(produto));
  const [salvando, setSalvando] = React.useState(false);

  const somenteLeitura = sincronizadoDeOrigem(produto.origem);
  const desabilitado = somenteLeitura || salvando;

  async function salvar() {
    const { corpo, erro } = corpoDaEdicao(rascunho, produto, t);
    if (erro) {
      toast.error(erro);
      return;
    }
    if (Object.keys(corpo).length === 0) {
      toast.error(t("Nada para alterar."));
      return;
    }
    setSalvando(true);
    try {
      await apiClient.patch(`/api/v1/products/${produto.id}`, corpo);
      toast.success(t("Produto atualizado"));
      aoFechar();
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid={`edicao-${produto.codigo}`}>
      {somenteLeitura ? (
        <p
          className="rounded-lg bg-warning-bg p-3 text-sm leading-snug text-warning-fg"
          data-testid="aviso-sincronizado"
        >
          {t("Sincronizado de")} {produto.origem}.{" "}
          {t("Edite na origem: o que você mudar aqui é sobrescrito na próxima sincronização.")}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className={ROTULO_DO_CAMPO}>
          {t("Código")}
          <Input
            value={rascunho.codigo}
            onChange={(e) => setRascunho({ ...rascunho, codigo: e.target.value })}
            disabled={desabilitado}
            data-testid="edicao-codigo"
          />
        </label>
        <label className={ROTULO_DO_CAMPO}>
          {t("Nome")}
          <Input
            value={rascunho.nome}
            onChange={(e) => setRascunho({ ...rascunho, nome: e.target.value })}
            disabled={desabilitado}
            data-testid="edicao-nome"
          />
        </label>
        <label className={`${ROTULO_DO_CAMPO} sm:col-span-2`}>
          {t("Descrição")}
          <Textarea
            value={rascunho.descricao}
            onChange={(e) => setRascunho({ ...rascunho, descricao: e.target.value })}
            rows={3}
            disabled={desabilitado}
            data-testid="edicao-descricao"
          />
        </label>
        <label className={ROTULO_DO_CAMPO}>
          {t("Marca")}
          <Input
            value={rascunho.marca}
            onChange={(e) => setRascunho({ ...rascunho, marca: e.target.value })}
            disabled={desabilitado}
            data-testid="edicao-marca"
          />
        </label>
        <label className={ROTULO_DO_CAMPO}>
          {t("Categoria")}
          <Input
            value={rascunho.categoria}
            onChange={(e) => setRascunho({ ...rascunho, categoria: e.target.value })}
            disabled={desabilitado}
            data-testid="edicao-categoria"
          />
        </label>
        <label className={ROTULO_DO_CAMPO}>
          {t("Preço de venda")}
          <Input
            value={rascunho.preco}
            onChange={(e) => setRascunho({ ...rascunho, preco: e.target.value })}
            placeholder="5.499,00"
            disabled={desabilitado}
            data-testid="edicao-preco"
          />
        </label>
        <label className={ROTULO_DO_CAMPO}>
          <span>
            {t("Custo")} <span className="font-normal text-muted-foreground">{t("(opcional)")}</span>
          </span>
          <Input
            value={rascunho.custo}
            onChange={(e) => setRascunho({ ...rascunho, custo: e.target.value })}
            placeholder="4.100,00"
            disabled={desabilitado}
            data-testid="edicao-custo"
          />
        </label>
      </div>

      <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-0">
        <input
          type="checkbox"
          checked={rascunho.controla_estoque}
          onChange={(e) => setRascunho({ ...rascunho, controla_estoque: e.target.checked })}
          disabled={desabilitado}
          className="size-4 rounded-sm accent-accent"
          data-testid="edicao-controla-estoque"
        />
        {t("Controlar estoque deste produto")}
      </label>
      {rascunho.controla_estoque ? (
        <label className={`${ROTULO_DO_CAMPO} w-32`}>
          {t("Quantidade")}
          <Input
            value={rascunho.quantidade}
            onChange={(e) => setRascunho({ ...rascunho, quantidade: e.target.value })}
            disabled={desabilitado}
            data-testid="edicao-quantidade"
          />
        </label>
      ) : null}

      <div className="mt-1 flex items-center justify-end gap-2">
        {somenteLeitura ? null : (
          <Button onClick={() => void salvar()} carregando={salvando} data-testid="salvar-edicao">
            {salvando ? t("Salvando…") : t("Salvar alterações")}
          </Button>
        )}
        <Button variant="ghost" onClick={aoFechar} data-testid="fechar-edicao">
          {t("Cancelar")}
        </Button>
      </div>
    </div>
  );
}
