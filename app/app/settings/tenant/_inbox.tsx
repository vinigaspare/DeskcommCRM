"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { atualizarBloqueioAteAssumir } from "@/app/actions/settings/atualizarInterfaceDaEmpresa";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { irAoDesafioDeMfa } from "@/lib/auth/ir-ao-desafio-de-mfa";
import { lerInterface } from "@/lib/navigation/interface";

interface Props {
  /** O que está gravado hoje em `organizations.interface_settings`. */
  initial: unknown;
}

/**
 * O bloqueio da caixa de mensagem até assumir (#3012), em
 * Configurações → Empresa — o mesmo cartão de preferências da ORGANIZAÇÃO que já
 * grava `interface_settings`.
 *
 * A regra viaja na preferência que já existe (nenhum schema novo). Este cartão
 * manda SÓ a chave (`atualizarBloqueioAteAssumir`), e o servidor a troca dentro
 * do que está gravado: mandar o objeto lido na montagem desfaria a escolha de
 * menu feita logo acima depois que a página abriu — as duas moram no mesmo campo.
 *
 * Ligada, vale para a EMPRESA toda: não é preferência de um vínculo, e não
 * concede nem tira acesso. Desligada é o padrão de quem nunca abriu esta tela.
 */
export function InboxDaEmpresaForm({ initial }: Props) {
  const t = useT();
  const [ligado, setLigado] = useState(
    () => lerInterface(initial).settings.bloquearAteAssumir === true,
  );
  const [isPending, startTransition] = useTransition();

  function salvar() {
    startTransition(async () => {
      const resultado = await atualizarBloqueioAteAssumir(ligado);
      if (resultado.ok) {
        toast.success(t("Bloqueio da caixa de mensagem salvo."));
        return;
      }
      if (resultado.error === "mfa_required") return irAoDesafioDeMfa();
      toast.error(t("Não foi possível salvar o bloqueio da caixa de mensagem."));
    });
  }

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="space-y-1">
        <h2 className="ds-titulo-de-cartao">{t("Conversas")}</h2>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "Regras de atendimento que valem para esta empresa inteira. Não mudam permissões: papel e acesso continuam decidindo o que cada pessoa alcança.",
          )}
        </p>
      </div>
      {/* Liga e desliga com o texto à esquerda. O estado e a chamada são os mesmos
          da caixa de marcar que havia aqui: nada é gravado até o botão. */}
      {/* Sem a caixa cinza dentro do cartão: o interruptor ficava 12px para
          dentro do da "Limpeza automática" logo acima (revisão de 19/11/2026). */}
      <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
        <div className="min-w-0 space-y-1">
          <Label htmlFor="bloquear-ate-assumir">
            {t("Bloquear a caixa de mensagem até o atendente assumir a conversa")}
          </Label>
          <p className="text-xs text-muted-foreground">
            {t(
              "Com a opção ligada, quem abre uma conversa sem responsável não consegue digitar nem enviar até clicar em Assumir. O botão Assumir continua sempre visível, e quem já assumiu continua respondendo normalmente.",
            )}
          </p>
        </div>
        <Switch
          id="bloquear-ate-assumir"
          checked={ligado}
          disabled={isPending}
          onCheckedChange={setLigado}
        />
      </div>
      <div className="flex sm:justify-end">
        <Button type="button" disabled={isPending} onClick={salvar} className="w-full sm:w-auto">
          {t("Aplicar regras de atendimento")}
        </Button>
      </div>
    </Card>
  );
}
