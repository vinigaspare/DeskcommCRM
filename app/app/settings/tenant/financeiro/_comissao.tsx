"use client";
/**
 * AS REGRAS DE COMISSÃO.
 *
 * Sem esta lista, `commission_rules` não tinha porta nenhuma: a rota que lança
 * item resolve o percentual a partir dela, então toda comissão nascia 0% em
 * toda instalação, e a precedência escrita na migration 0240 nunca era exercida.
 *
 * ⚠️ A TELA EXPLICA A PRECEDÊNCIA, porque ela não é adivinhável e decide
 * dinheiro: a regra mais ESPECÍFICA vence, nunca a de maior percentual. Sem esse
 * texto, quem cadastrasse "Ana 40%" e depois "Ana em manicure 10%" concluiria
 * que a segunda foi ignorada.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SeletorNativo } from "@/components/settings/SeletorNativo";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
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

export type Regra = {
  id: string;
  name: string;
  attendant_user_id: string | null;
  event_type_id: string | null;
  percent: number;
};

/** O formato de `/api/v1/team/assignable`: o nome vem em `full_name`. */
export type Pessoa = { user_id: string; full_name: string | null };
export type Servico = { id: string; name: string };

export function RegrasDeComissao({
  regras,
  pessoas,
  servicos,
  podeEditar,
  carregando,
  onCriar,
  onEditar,
  onInativar,
}: {
  regras: Regra[];
  pessoas: Pessoa[];
  servicos: Servico[];
  podeEditar: boolean;
  carregando: boolean;
  onCriar: (corpo: Record<string, unknown>) => void;
  /** #2641: editar sem desativar-e-recriar — o corpo é o mesmo da criação. */
  onEditar: (id: string, corpo: Record<string, unknown>, aoSalvar: () => void) => void;
  onInativar: (id: string) => void;
}) {
  const t = useT();
  const [pessoaId, setPessoaId] = useState("");
  const [servicoId, setServicoId] = useState("");
  const [percentual, setPercentual] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);

  const limpar = () => {
    setPessoaId("");
    setServicoId("");
    setPercentual("");
    setEditandoId(null);
  };

  const numero = Number(String(percentual).replace(",", "."));
  const percentualValido = Number.isFinite(numero) && numero >= 0 && numero <= 100;
  // Pelo menos um alvo, que é o mesmo que o CHECK do banco exige: uma regra sem
  // pessoa e sem serviço seria a regra "de tudo", que é outra coisa.
  const temAlvo = pessoaId !== "" || servicoId !== "";

  const nomeDaPessoa = (id: string) => {
    const p = pessoas.find((x) => x.user_id === id);
    return p?.full_name ?? t("alguém");
  };
  const nomeDoServico = (id: string) => servicos.find((x) => x.id === id)?.name ?? t("um serviço");

  /** O nome é rótulo de lista montado da mesma forma na criação e na edição. */
  const nomeSugerido = () =>
    pessoaId && servicoId
      ? `${nomeDaPessoa(pessoaId)} · ${nomeDoServico(servicoId)}`
      : pessoaId
        ? nomeDaPessoa(pessoaId)
        : nomeDoServico(servicoId);

  const rotuloDe = (r: Regra) => {
    if (r.attendant_user_id && r.event_type_id) {
      return `${nomeDaPessoa(r.attendant_user_id)} · ${nomeDoServico(r.event_type_id)}`;
    }
    if (r.attendant_user_id) return nomeDaPessoa(r.attendant_user_id);
    if (r.event_type_id) return nomeDoServico(r.event_type_id);
    return r.name;
  };

  return (
    <CartaoDeSecao
      id="financeiro-comissao"
      titulo={t("Comissão")}
      descricao={t("Quanto cada pessoa recebe por atendimento. Sem regra, a comissão é zero.")}
      nota={t(
        "A regra mais específica vence: pessoa e serviço vence pessoa, que vence serviço. Não é o maior percentual que ganha.",
      )}
    >
      {podeEditar ? (
        <div className={CLASSE_DOS_CAMPOS}>
          <SeletorNativo
            aria-label={t("Pessoa")}
            className="sm:w-auto sm:min-w-44"
            value={pessoaId}
            onChange={(e) => setPessoaId(e.target.value)}
          >
            <option value="">{t("Qualquer pessoa")}</option>
            {pessoas.map((p) => (
              <option key={p.user_id} value={p.user_id}>
                {p.full_name ?? t("Sem nome")}
              </option>
            ))}
          </SeletorNativo>

          <SeletorNativo
            aria-label={t("Serviço")}
            className="sm:w-auto sm:min-w-44"
            value={servicoId}
            onChange={(e) => setServicoId(e.target.value)}
          >
            <option value="">{t("Qualquer serviço")}</option>
            {servicos.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SeletorNativo>

          <Input
            aria-label={t("Percentual")}
            className="sm:w-24"
            placeholder="30"
            inputMode="decimal"
            value={percentual}
            onChange={(e) => setPercentual(e.target.value)}
          />

          <Button

            variant="outline"

            disabled={!temAlvo || !percentualValido || percentual === ""}
            onClick={() => {
              // O nome é montado a partir do que foi escolhido, e continua
              // editável no banco: é rótulo de lista, não a regra.
              const corpo = {
                name: nomeSugerido(),
                attendant_user_id: pessoaId || null,
                event_type_id: servicoId || null,
                percent: numero,
              };
              if (editandoId) onEditar(editandoId, corpo, limpar);
              else onCriar(corpo);
            }}
          >
            {editandoId ? t("Salvar") : t("Adicionar regra")}
          </Button>
          {editandoId ? (
            <Button variant="ghost" size="sm" onClick={limpar}>
              {t("Cancelar")}
            </Button>
          ) : null}

          {!temAlvo ? (
            <p className="w-full text-xs text-text-muted">
              {t("Escolha ao menos uma pessoa ou um serviço.")}
            </p>
          ) : null}
        </div>
      ) : null}

      {carregando ? (
        <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "lista", linhas: 2 }]} />
      ) : regras.length === 0 ? (
        <SecaoVazia>{t("Nenhuma regra de comissão. Todo item entra com zero.")}</SecaoVazia>
      ) : (
        <ul className={CLASSE_DA_LISTA}>
          {regras.map((r) => (
            <li key={r.id} className={CLASSE_DA_LINHA}>
              <span className="min-w-0 break-words">
                {rotuloDe(r)} · {r.percent}%
              </span>
              {podeEditar ? (
                <span className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-accent-700"
                    onClick={() => {
                      // Preenche o MESMO formulário da criação com a regra
                      // escolhida; o Salvar manda o PATCH (#2641).
                      setPessoaId(r.attendant_user_id ?? "");
                      setServicoId(r.event_type_id ?? "");
                      setPercentual(String(r.percent));
                      setEditandoId(r.id);
                    }}
                  >
                    {t("Editar")}
                  </Button>
                  <button
                    type="button"
                    aria-label={t("Remover regra")}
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
