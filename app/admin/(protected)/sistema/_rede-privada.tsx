"use client";

import { useState, useTransition } from "react";

import { updateRedePrivadaDoBancoExterno } from "@/app/actions/settings/updateRedePrivadaDoBancoExterno";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { MENSAGEM_DA_RECUSA_DE_ESCRITA, ehRecusaDeEscrita } from "@/lib/auth/recusa-de-escrita-de-admin";

/**
 * A rede privada do servidor como destino do banco externo. Bloqueada por
 * padrão: quem cadastra a conexão é o admin de uma empresa, e a rede é de quem
 * administra a instalação. Mesmo desenho dos interruptores de módulo: salva no
 * clique, volta no erro, e a trilha de auditoria guarda quem trocou.
 */
export function FormularioDaRedePrivadaDoBanco({ inicial }: { inicial: boolean }) {
  const t = useT();
  const [ligado, setLigado] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, startTransition] = useTransition();

  function trocar(valor: boolean) {
    setErro(null);
    setLigado(valor);
    startTransition(async () => {
      const r = await updateRedePrivadaDoBancoExterno({ ligado: valor });
      if (!r.ok) {
        setLigado(!valor);
        setErro(
          t(
            ehRecusaDeEscrita(r.error)
              ? MENSAGEM_DA_RECUSA_DE_ESCRITA[r.error]
              : "Não deu para salvar. Tente de novo em instantes.",
          ),
        );
      }
    });
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-4 sm:pt-5">
        <div className="flex items-start justify-between gap-4 rounded-lg bg-surface-elevated p-4">
          <div className="space-y-1">
            <Label htmlFor="banco-externo-rede-privada" className="text-base">
              {t("Banco externo na rede privada do servidor")}
            </Label>
            <p className="text-sm text-muted-foreground">
              {t(
                "Desligado, nenhuma empresa conecta um banco por endereço da rede privada (10.x, 172.16 a 172.31, 192.168.x), e as conexões que já apontam para lá ficam guardadas, mas não conectam. Ligue só se o banco de uma empresa mora na rede local deste servidor e você confia em quem administra as empresas daqui. A rede interna dos serviços desta instalação e o próprio servidor seguem fora de alcance mesmo ligado.",
              )}
            </p>
          </div>
          <Switch
            id="banco-externo-rede-privada"
            checked={ligado}
            onCheckedChange={trocar}
            disabled={pendente}
            aria-label={t("Banco externo na rede privada do servidor")}
          />
        </div>
        {erro && (
          <p className="text-sm text-destructive" role="alert">
            {erro}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
