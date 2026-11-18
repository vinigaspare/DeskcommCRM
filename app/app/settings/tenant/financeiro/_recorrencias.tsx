"use client";
/**
 * OS LANÇAMENTOS QUE SE REPETEM.
 *
 * Aluguel, internet, contador. Sem isto a saída era lançar à mão todo mês — a
 * que se esquece em fevereiro e faz o relatório do mês parecer melhor do que foi.
 *
 * ⚠️ A TELA DIZ QUE NASCE PENDENTE, e não é detalhe de implementação: quem
 * cadastra um aluguel precisa saber que o sistema vai abrir a conta a pagar, não
 * dar a conta por paga. Sem essa frase, o saldo do mês pareceria errado e a
 * pessoa desconfiaria do número, que é pior do que desconfiar da frase.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SeletorNativo } from "@/components/settings/SeletorNativo";
import { Input } from "@/components/ui/input";
import { useMoedaDaOrgAtiva } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { MOEDA_PADRAO, formatCents, parseReaisToCents } from "@/lib/money";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { X } from "@/lib/ui/icons";

import {
  CartaoDeSecao,
  CLASSE_DA_LINHA,
  CLASSE_DA_LISTA,
  CLASSE_DO_BOTAO_DE_REMOVER,
  CLASSE_DOS_CAMPOS,
  SecaoVazia,
} from "./_pecas";

export type Recorrencia = {
  id: string;
  name: string;
  account_id: string;
  direction: "in" | "out";
  amount_cents: number;
  /** A moeda da própria linha: o valor é escrito nela, nunca numa moeda fixa (#1531). */
  currency: string;
  day_of_month: number;
};

export type ContaDoCatalogo = { id: string; name: string };

export function Recorrencias({
  recorrencias,
  contas,
  podeEditar,
  carregando,
  onCriar,
  onEditar,
  onInativar,
}: {
  recorrencias: Recorrencia[];
  contas: ContaDoCatalogo[];
  podeEditar: boolean;
  carregando: boolean;
  onCriar: (corpo: Record<string, unknown>) => void;
  /** #2641: editar sem desativar-e-recriar — o corpo é o mesmo da criação. */
  onEditar: (id: string, corpo: Record<string, unknown>, aoSalvar: () => void) => void;
  onInativar: (id: string) => void;
}) {
  const t = useT();
  const [nome, setNome] = useState("");
  const [valor, setValor] = useState("");
  const [dia, setDia] = useState("5");
  const [direcao, setDirecao] = useState<"in" | "out">("out");
  const [contaId, setContaId] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);

  const limpar = () => {
    setNome("");
    setValor("");
    setDia("5");
    setDirecao("out");
    setContaId("");
    setEditandoId(null);
  };

  // A moeda da organização é a régua do valor digitado (#3367): em dólar `1,300`
  // é mil e trezentos. A `currency` gravada na recorrência (e na conta do
  // catálogo) ainda nasce no padrão BRL (ver #3379). O leitor de sessão lê a
  // mesma coluna (`organizations.currency`) que `moedaDaOrganizacao` lê no
  // servidor.
  const moeda = useMoedaDaOrgAtiva() ?? MOEDA_PADRAO;
  const cents = parseReaisToCents(valor, moeda);
  const diaNumero = Number(dia);
  const diaValido = Number.isInteger(diaNumero) && diaNumero >= 1 && diaNumero <= 31;
  const pode = nome.trim().length >= 2 && cents !== null && cents > 0 && diaValido && contaId !== "";

  return (
    <CartaoDeSecao
      id="financeiro-todo-mes"
      titulo={t("Todo mês")}
      descricao={t("Aluguel, internet, contador. O sistema abre a conta no dia certo.")}
      nota={t(
        "Nasce como conta a pagar, nunca como paga: o sistema sabe que vence, não sabe se você pagou.",
      )}
    >
      {podeEditar ? (
        <div className={CLASSE_DOS_CAMPOS}>
          <Input
            aria-label={t("Nome do lançamento")}
            className="sm:w-56"
            placeholder={t("Ex.: Aluguel")}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />

          <SeletorNativo
            aria-label={t("Entrada ou saída")}
            className="sm:w-auto sm:min-w-44"
            value={direcao}
            onChange={(e) => setDirecao(e.target.value as "in" | "out")}
          >
            <option value="out">{t("Saída")}</option>
            <option value="in">{t("Entrada")}</option>
          </SeletorNativo>

          <SeletorNativo
            aria-label={t("Conta")}
            className="sm:w-auto sm:min-w-44"
            value={contaId}
            onChange={(e) => setContaId(e.target.value)}
          >
            <option value="">{t("Escolha a conta")}</option>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SeletorNativo>

          <Input
            aria-label={t("Valor")}
            className="sm:w-28"
            placeholder="0,00"
            inputMode="decimal"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />

          <label className="flex flex-col gap-1 text-xs text-text-muted">
            {t("Dia do mês")}
            <Input
              className="sm:w-20"
              inputMode="numeric"
              value={dia}
              onChange={(e) => setDia(e.target.value)}
            />
          </label>

          <Button

            variant="outline"

            disabled={!pode}
            onClick={() => {
              const corpo = {
                name: nome.trim(),
                account_id: contaId,
                direction: direcao,
                amount_cents: cents,
                day_of_month: diaNumero,
              };
              if (editandoId) onEditar(editandoId, corpo, limpar);
              else onCriar(corpo);
            }}
          >
            {editandoId ? t("Salvar") : t("Adicionar")}
          </Button>
          {editandoId ? (
            <Button variant="ghost" size="sm" onClick={limpar}>
              {t("Cancelar")}
            </Button>
          ) : null}

          {/*
            O aviso do dia 31 aparece só quando alguém escolhe um dia que não
            existe em todo mês. Dizer isso sempre seria ruído; dizer na hora
            evita a dúvida de "vai pular fevereiro?".
          */}
          {diaValido && diaNumero > 28 ? (
            <p className="w-full text-xs text-text-muted">
              {t("Nos meses mais curtos, cai no último dia do mês.")}
            </p>
          ) : null}
        </div>
      ) : null}

      {carregando ? (
        <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "lista", linhas: 2 }]} />
      ) : recorrencias.length === 0 ? (
        <SecaoVazia>{t("Nenhum lançamento recorrente.")}</SecaoVazia>
      ) : (
        <ul className={CLASSE_DA_LISTA}>
          {recorrencias.map((r) => (
            <li key={r.id} className={CLASSE_DA_LINHA}>
              <span className="min-w-0 break-words">
                {r.name} · {r.direction === "out" ? t("Saída") : t("Entrada")} ·{" "}
                {formatCents(r.amount_cents, r.currency)} · {t("dia")} {r.day_of_month}
              </span>
              {podeEditar ? (
                <span className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-accent-700"
                    onClick={() => {
                      // Preenche o MESMO formulário da criação com o
                      // lançamento escolhido; o Salvar manda o PATCH (#2641).
                      setNome(r.name);
                      setDirecao(r.direction);
                      setContaId(r.account_id);
                      setValor((r.amount_cents / 100).toFixed(2).replace(".", ","));
                      setDia(String(r.day_of_month));
                      setEditandoId(r.id);
                    }}
                  >
                    {t("Editar")}
                  </Button>
                  <button
                    type="button"
                    aria-label={t("Remover lançamento recorrente")}
                    onClick={() => onInativar(r.id)}
                    className={CLASSE_DO_BOTAO_DE_REMOVER}
                  >
                    <X size={16} aria-hidden />
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </CartaoDeSecao>
  );
}
