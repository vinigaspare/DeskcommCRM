"use client";
/**
 * O menu de filas na entrada: a porta de `settings.menu_filas`. A regra mora em
 * `lib/atendimento/menu-filas/`; a gravação, em `/api/v1/settings/menu-filas`.
 *
 * Com o módulo de setores desligado a tela não some: ela diz como ligar, porque o
 * dono da empresa não tem como adivinhar que o recurso existe atrás de outra chave.
 */
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import {
  opcoesVigentes,
  textoComOpcoes,
  type ConfigMenuFilas,
  type SetorDoMenu,
} from "@/lib/atendimento/menu-filas/config";
import { LinhaDeChave } from "./_pecas";

const NUMEROS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
// 16px e 44px no celular (o iPhone dá zoom em campo com menos de 16px); 14px no computador.
const SELECT = "min-h-11 rounded-md border bg-background p-2 text-base lg:min-h-0 lg:text-sm";

export function MenuFilasForm({
  initial,
  moduloLigado,
  setores,
  podeLigarModulo,
}: {
  initial: ConfigMenuFilas;
  moduloLigado: boolean;
  setores: SetorDoMenu[];
  podeLigarModulo: boolean;
}) {
  const t = useT();
  // Opção de setor que foi apagado sai do rascunho: a tela não oferece o que não existe.
  const [form, setForm] = useState<ConfigMenuFilas>(() => ({
    ...initial,
    opcoes: initial.opcoes.filter((o) => setores.some((s) => s.id === o.setor_id)),
  }));
  const [salvo, setSalvo] = useState(form);
  const [isPending, startTransition] = useTransition();
  const sujo = JSON.stringify(form) !== JSON.stringify(salvo);

  if (!moduloLigado) {
    return (
      <Card className="space-y-2 p-4 sm:p-5" data-testid="menu-filas-modulo-desligado">
        <h3 className="ds-titulo-de-cartao">{t("Menu de filas na entrada")}</h3>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "O menu pergunta ao cliente com qual setor ele quer falar, e o rodízio entrega a conversa a quem é daquele setor. Ele depende do módulo Setores de atendimento, que está desligado nesta instalação.",
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {podeLigarModulo ? (
            <>
              {t("Para ligar, abra")}{" "}
              <Link href="/admin/sistema#modulo-setores" className="underline">
                {t("Administração › Sistema")}
              </Link>{" "}
              {t("e ligue Setores de atendimento. Depois cadastre os setores em Equipe › Setores.")}
            </>
          ) : (
            t(
              "Para ligar, peça a quem administra o servidor que ligue Setores de atendimento em Administração › Sistema. Depois cadastre os setores em Equipe › Setores.",
            )
          )}
        </p>
      </Card>
    );
  }

  const faltaOpcao = form.ativo && form.opcoes.length === 0;
  const faltaTexto = form.ativo && (!form.mensagem.trim() || !form.mensagem_invalida.trim());
  const setoresDisponiveis = (atual: string) =>
    setores.filter((s) => s.id === atual || !form.opcoes.some((o) => o.setor_id === s.id));
  const proximoNumero = NUMEROS.find((n) => !form.opcoes.some((o) => o.numero === n));
  const setorLivre = setores.find((s) => !form.opcoes.some((o) => o.setor_id === s.id));
  const vigentes = opcoesVigentes(form, setores);

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/menu-filas", form);
        setSalvo(form);
        toast.success(t("Menu de filas salvo."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-4" data-testid="form-menu-filas">
      <Card className="space-y-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao">{t("Menu de filas na entrada")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t(
              "Ligado, a primeira mensagem de um atendimento novo recebe a pergunta, e a conversa só vai para o rodízio depois da escolha. O número escolhido leva ao setor: só quem é daquele setor recebe a conversa. Resposta inválida recebe a mensagem de opção inválida no máximo duas vezes. Depois disso, ou 30 minutos sem resposta, a conversa vai para o rodízio geral. Não vale para conversas que o agente de IA atende, nem para quem já tem responsável.",
            )}
          </p>
        </div>
        <LinhaDeChave
          id="menu-filas-ativo"
          testid="menu-filas-ativo"
          titulo={t("Perguntar o setor na primeira mensagem")}
          ligada={form.ativo}
          desligada={isPending}
          aoMudar={(ativo) => setForm((f) => ({ ...f, ativo }))}
        />

        <div className="space-y-1">
          <Label htmlFor="menu-filas-mensagem">{t("Mensagem do menu")}</Label>
          <Textarea
            id="menu-filas-mensagem"
            rows={2}
            maxLength={1000}
            value={form.mensagem}
            disabled={isPending}
            placeholder={t("Olá! Com qual setor você quer falar? Responda só com o número.")}
            onChange={(e) => setForm((f) => ({ ...f, mensagem: e.target.value }))}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("Opções")}</legend>
          {setores.length === 0 ? (
            <p className="text-xs text-muted-foreground" data-testid="menu-filas-sem-setor">
              {t("Nenhum setor cadastrado ainda. Cadastre em")}{" "}
              <Link href="/app/team?aba=setores" className="underline">
                {t("Equipe › Setores")}
              </Link>
              .
            </p>
          ) : null}
          {form.opcoes.map((opcao, indice) => (
            <div
              key={indice}
              className="flex flex-wrap items-center gap-2"
              data-testid={`menu-filas-opcao-${indice}`}
            >
              <select
                aria-label={t("Número da opção")}
                className={SELECT}
                value={opcao.numero}
                disabled={isPending}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    opcoes: f.opcoes.map((o, i) =>
                      i === indice ? { ...o, numero: Number(e.target.value) } : o,
                    ),
                  }))
                }
              >
                {NUMEROS.filter(
                  (n) => n === opcao.numero || !form.opcoes.some((o) => o.numero === n),
                ).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <select
                aria-label={t("Setor da opção")}
                className={`${SELECT} min-w-48 flex-1`}
                value={opcao.setor_id}
                disabled={isPending}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    opcoes: f.opcoes.map((o, i) =>
                      i === indice ? { ...o, setor_id: e.target.value } : o,
                    ),
                  }))
                }
              >
                {setoresDisponiveis(opcao.setor_id).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isPending}
                onClick={() =>
                  setForm((f) => ({ ...f, opcoes: f.opcoes.filter((_, i) => i !== indice) }))
                }
              >
                {t("Tirar")}
              </Button>
              {setores.find((s) => s.id === opcao.setor_id)?.membrosAtivos === 0 ? (
                <p
                  className="w-full text-xs text-warning-fg"
                  data-testid={`menu-filas-setor-vazio-${indice}`}
                >
                  {t(
                    "Setor sem atendente ativo: esta opção não aparece para o cliente até alguém entrar nele.",
                  )}
                </p>
              ) : null}
            </div>
          ))}
          {proximoNumero !== undefined && setorLivre ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              data-testid="menu-filas-incluir"
              onClick={() =>
                setForm((f) => ({
                  ...f,
                  opcoes: [...f.opcoes, { numero: proximoNumero, setor_id: setorLivre.id }],
                }))
              }
            >
              {t("Incluir opção")}
            </Button>
          ) : null}
        </fieldset>

        <div className="space-y-1">
          <Label htmlFor="menu-filas-invalida">{t("Mensagem de opção inválida")}</Label>
          <Textarea
            id="menu-filas-invalida"
            rows={2}
            maxLength={1000}
            value={form.mensagem_invalida}
            disabled={isPending}
            placeholder={t("Não entendi. Responda só com o número de uma das opções.")}
            onChange={(e) => setForm((f) => ({ ...f, mensagem_invalida: e.target.value }))}
          />
        </div>

        {form.mensagem.trim() && vigentes.length > 0 ? (
          <div className="space-y-1">
            <p className="text-xs font-medium">{t("O cliente vai ler")}</p>
            <p
              className="rounded-lg bg-surface-elevated p-2 text-xs whitespace-pre-wrap"
              data-testid="menu-filas-previa"
            >
              {textoComOpcoes(form.mensagem.trim(), vigentes)}
            </p>
          </div>
        ) : null}
      </Card>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={isPending || !sujo || faltaOpcao || faltaTexto}>
          {isPending ? t("Salvando…") : t("Salvar menu")}
        </Button>
        {faltaOpcao ? (
          <span className="text-xs text-destructive">
            {t("Inclua pelo menos uma opção para poder ligar.")}
          </span>
        ) : faltaTexto ? (
          <span className="text-xs text-destructive">
            {t("Escreva as duas mensagens para poder ligar.")}
          </span>
        ) : sujo ? (
          <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span>
        ) : null}
      </div>
    </form>
  );
}
