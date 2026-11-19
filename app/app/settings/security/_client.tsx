"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";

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
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SeletorNativo } from "@/components/settings/SeletorNativo";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { RecoveryCodesPanel } from "@/components/auth/RecoveryCodesPanel";
import { MfaEnrollModal } from "@/components/auth/MfaEnrollModal";
import { regenerateRecoveryCodes } from "@/app/actions/settings/regenerateRecoveryCodes";
import { irAoDesafioDeMfa } from "@/lib/auth/ir-ao-desafio-de-mfa";
import { signOutEverywhere } from "@/app/actions/settings/signOutEverywhere";
import { esquecerDispositivosConfiaveis } from "@/app/actions/settings/esquecerDispositivosConfiaveis";
import type { DispositivoConfiavel } from "@/lib/auth/dispositivo-confiavel";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { definirExigenciaDeMfa, desativarMfaDaConta } from "@/app/actions/auth/politicaDeMfa";
import { ROTULO_DO_PAPEL } from "@/lib/auth/types";
import type { PapelMinimoDeMfa } from "@/lib/auth/politica-mfa";
import { PainelDeChamadaDeVoz } from "@/components/voice/PainelDeChamadaDeVoz";
import { useT } from "@/hooks/i18n/useT";
import { Check, Globe } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/** A moldura de todo cartão desta tela (base E): respiro e ritmo iguais. */
const CARTAO = "space-y-3 p-4 sm:p-5";
/** A linha cinza de explicação embaixo do título do cartão. */
const EXPLICACAO = "text-[13px] leading-snug text-muted-foreground";

export function SecurityClient({
  mfaEnrolled,
  obrigatorio,
  podeExigirDaEquipe,
  papelMinimo,
  diasDeCarencia,
  dispositivos,
  semCodigos = false,
}: {
  mfaEnrolled: boolean;
  /** A política obriga esta pessoa a ter a verificação? */
  obrigatorio: boolean;
  /** Só admin muda a regra da empresa. */
  podeExigirDaEquipe: boolean;
  /** O nível mínimo EFETIVO da organização (o legado já resolvido). */
  papelMinimo: PapelMinimoDeMfa;
  /** `mfa_grace_days` atual, 0..30. */
  diasDeCarencia: number;
  /** Navegadores dispensados do código até `expires_at`. */
  dispositivos: DispositivoConfiavel[];
  /** Verificação ligada e nenhum código de recuperação por usar. */
  semCodigos?: boolean;
}) {
  const t = useT();
  const tagDeIdioma = useTagDeIdioma();
  const [esquecendo, startEsquecer] = useTransition();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [gerouAgora, setGerouAgora] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isSigningOut, startSignOut] = useTransition();
  const [ativando, setAtivando] = useState(false);
  const [mexendo, startMexer] = useTransition();
  const [confirmRegenerar, setConfirmRegenerar] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDesligarMfa, setConfirmDesligarMfa] = useState(false);
  // Os dois campos da política NÃO salvam sozinhos: com um número de dias no
  // meio, salvar a cada tecla regravaria `mfa_policy_changed_at` e reiniciaria a
  // carência de todo mundo. Salvam no botão, e só quando algo mudou.
  const [novoPapel, setNovoPapel] = useState<PapelMinimoDeMfa>(papelMinimo);
  const [novosDias, setNovosDias] = useState<number>(diasDeCarencia);

  /** Algo mudou desde que a página abriu — o único motivo para existir o botão. */
  const mudou = novoPapel !== papelMinimo || novosDias !== diasDeCarencia;

  function salvarPolitica() {
    startMexer(async () => {
      const r = await definirExigenciaDeMfa({ minRole: novoPapel, graceDays: novosDias });
      if (!r.ok) {
        toast.error(t(r.erro));
        return;
      }
      toast.success(t("A política de verificação foi salva."));
      window.location.reload();
    });
  }

  function handleRegenerate() {
    startTransition(async () => {
      const r = await regenerateRecoveryCodes();
      if (r.ok) {
        setCodes(r.recovery_codes);
        setGerouAgora(true);
        toast.success(t("Novos códigos gerados."));
      } else if (r.error === "mfa_required") {
        irAoDesafioDeMfa();
      } else {
        // O `error` é código (`mfa_not_enrolled`) ou a mensagem crua do banco, em inglês — a tela
        // mostrava « Erro: mfa_not_enrolled » em todo idioma.
        toast.error(
          r.error === "unauthenticated"
            ? t("Sua sessão expirou. Entre de novo.")
            : r.error === "mfa_not_enrolled"
              ? t("Ative a verificação em duas etapas antes de gerar códigos.")
              : t("Não consegui salvar essa mudança agora."),
        );
      }
    });
  }

  function handleSignOutAll() {
    startSignOut(async () => {
      await signOutEverywhere();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* O modal é o MESMO do bloqueador de tela cheia — reusado, não copiado.
          Ele recarrega a página ao terminar, e o servidor reavalia o estado. */}
      {ativando ? <MfaEnrollModal motivo="escolha" /> : null}

      {/* Os dois cartões da conta lado a lado no computador, como no desenho. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className={CARTAO}>
          {/* O selo vai junto do título e desce para a linha de baixo quando
              não cabe: no celular ele espremia o título em duas linhas. */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="ds-titulo-de-cartao">{t("Verificação em duas etapas")}</h2>
              <Badge
                variant={mfaEnrolled ? "success" : "warning"}
                className="shrink-0 text-[13px] whitespace-nowrap"
              >
                {mfaEnrolled ? <Check aria-hidden className="size-3.5" /> : null}
                {mfaEnrolled ? t("Ativada") : t("Desativada")}
              </Badge>
            </div>
            <p className={cn(EXPLICACAO, "mt-1")}>
              {t(
                "Além da senha, o sistema pede um código de 6 dígitos que só existe no seu celular. É a proteção que segura uma senha vazada.",
              )}
            </p>
          </div>

          {mfaEnrolled ? (
            <div className="flex flex-col gap-2">
              {obrigatorio ? (
                <p className={EXPLICACAO}>
                  {t(
                    "Ela é obrigatória para você nesta empresa, então não dá para desligar aqui. Um administrador pode mudar essa regra abaixo.",
                  )}
                </p>
              ) : (
                <Button
                  variant="secondary"
                  className="self-start"
                  disabled={mexendo}
                  onClick={() => setConfirmDesligarMfa(true)}
                >
                  {mexendo ? t("Desligando…") : t("Desligar")}
                </Button>
              )}
            </div>
          ) : (
            <Button className="self-start" onClick={() => setAtivando(true)}>
              {t("Ativar")}
            </Button>
          )}
        </Card>

        <Card className={CARTAO}>
          <h2 className="ds-titulo-de-cartao">{t("Códigos de recuperação")}</h2>
          <p className={EXPLICACAO}>
            {t("Use se perder acesso ao autenticador. Cada código é de uso único.")}
          </p>
          {codes ? (
            <RecoveryCodesPanel codes={codes} onAcknowledge={() => setCodes(null)} />
          ) : mfaEnrolled && semCodigos && !gerouAgora ? (
            <div role="status" className="space-y-3 rounded-lg bg-warning-bg p-3 text-sm">
              <p>
                {t(
                  "Você está sem códigos de recuperação válidos: os gerados antes da última atualização deixaram de valer, e cada código só vale uma vez. Sem eles, perder o celular tira o seu acesso.",
                )}
              </p>
              <Button size="sm" disabled={isPending} onClick={() => setConfirmRegenerar(true)}>
                {isPending ? t("Gerando…") : t("Gere novos códigos de recuperação")}
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              disabled={!mfaEnrolled || isPending}
              onClick={() => setConfirmRegenerar(true)}
            >
              {isPending ? t("Gerando…") : t("Regenerar códigos de recuperação")}
            </Button>
          )}
          {!mfaEnrolled && (
            <p className={EXPLICACAO}>
              {t("Ative a verificação em duas etapas antes de gerar códigos.")}
            </p>
          )}
        </Card>
      </div>

      {podeExigirDaEquipe ? (
        <Card className={CARTAO}>
          <h2 className="ds-titulo-de-cartao">{t("Exigir da equipe")}</h2>
          <p className={EXPLICACAO}>
            {t(
              "Escolha quem precisa configurar a verificação em duas etapas. Ligue se a sua equipe mexe com dados de clientes: é a diferença entre uma senha vazada virar um susto ou virar um vazamento.",
            )}
          </p>

          {/* As regras antes dos campos (revisão de 19/11/2026): depois do
              "Salvar", no celular, elas eram lidas só depois do botão. */}
          <p className={EXPLICACAO}>
            {t(
              "O nível escolhido alcança esse papel e todos os acima dele. Quem já tem segundo fator continua provando a cada entrada, qualquer que seja esta escolha.",
            )}
          </p>
          <p className={EXPLICACAO}>
            {t(
              "A carência vai de 0 a 30 dias: durante o prazo ninguém é bloqueado, e depois dele a tela trava até o cadastro. O prazo começa na mudança da regra ou na entrada da pessoa na empresa, o que for mais tarde.",
            )}
          </p>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">
              {t("Nível mínimo")}
              <SeletorNativo
                id="mfa-papel-minimo"
                className="font-normal"
                value={novoPapel}
                disabled={mexendo}
                onChange={(e) => setNovoPapel(e.target.value as PapelMinimoDeMfa)}
              >
                <option value="none">{t("Não exigir de ninguém")}</option>
                {(["admin", "manager", "agent", "viewer"] as const).map((p) => (
                  <option key={p} value={p}>
                    {t(ROTULO_DO_PAPEL[p])}
                  </option>
                ))}
              </SeletorNativo>
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("Dias de carência")}
              <Input
                id="mfa-carencia-dias"
                type="number"
                min={0}
                max={30}
                className="w-24 font-normal"
                value={novosDias}
                disabled={mexendo || novoPapel === "none"}
                onChange={(e) =>
                  setNovosDias(Math.min(30, Math.max(0, Number(e.target.value) || 0)))
                }
              />
            </label>

            {/* Tamanho padrão: 36px, a altura do campo ao lado (era 32px). */}
            <Button disabled={!mudou || mexendo} onClick={salvarPolitica}>
              {mexendo ? t("Salvando…") : t("Salvar")}
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Chamada de voz: a outra decisão de RISCO da organização que vive
          nesta tela. Ele mesmo decide se aparece — some quando a instalação
          não tem a feature ou quem lê não pode enxergá-la. */}
      <PainelDeChamadaDeVoz />

      {mfaEnrolled ? (
        <Card className={CARTAO}>
          <h2 className="ds-titulo-de-cartao">{t("Dispositivos confiáveis")}</h2>
          <p className={EXPLICACAO}>
            {t(
              "Navegadores onde você marcou “Confiar neste dispositivo”. Neles o login não pede o código por 30 dias.",
            )}
          </p>
          {dispositivos.length === 0 ? (
            <p className={EXPLICACAO}>{t("Nenhum dispositivo confiável.")}</p>
          ) : (
            <>
              {/* As linhas entram no cartão que já existe: sem cartão dentro de cartão. */}
              <ListaAgrupada semCartao className="-mx-4 sm:-mx-5">
                {dispositivos.map((d) => (
                  <LinhaDaLista
                    key={d.id}
                    inicio={<Globe aria-hidden className="size-5 text-muted-foreground" />}
                    titulo={d.user_agent ?? t("Navegador desconhecido")}
                    descricao={
                      <>
                        {t("Confiável até")}{" "}
                        {new Date(d.expires_at).toLocaleDateString(tagDeIdioma)}
                      </>
                    }
                  />
                ))}
              </ListaAgrupada>
              <Button
                variant="secondary"
                size="sm"
                disabled={esquecendo}
                onClick={() =>
                  startEsquecer(async () => {
                    const r = await esquecerDispositivosConfiaveis();
                    if (r.ok)
                      toast.success(t("Os dispositivos voltam a pedir o código no próximo login."));
                  })
                }
              >
                {esquecendo ? t("Esquecendo…") : t("Esquecer todos os dispositivos")}
              </Button>
            </>
          )}
        </Card>
      ) : null}

      <Card className={CARTAO}>
        <h2 className="ds-titulo-de-cartao">{t("Sessões ativas")}</h2>
        <p className={EXPLICACAO}>
          {t(
            "A lista de sessões chega em breve. Por enquanto, saia de todos os dispositivos de uma vez.",
          )}
        </p>
        <Button variant="secondary" disabled={isSigningOut} onClick={() => setConfirmSignOut(true)}>
          {isSigningOut ? t("Saindo…") : t("Sair de todos os dispositivos")}
        </Button>
      </Card>

      <AlertDialog open={confirmRegenerar} onOpenChange={setConfirmRegenerar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Gerar novos códigos de recuperação?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Os códigos atuais são invalidados imediatamente.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRegenerate}>{t("Confirmar")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmSignOut} onOpenChange={setConfirmSignOut}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Sair de todos os dispositivos?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Você precisará fazer login de novo em cada um deles.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleSignOutAll}>{t("Confirmar")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDesligarMfa} onOpenChange={setConfirmDesligarMfa}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Desligar a verificação em duas etapas?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sua conta fica sem essa camada de proteção até você ativar de novo.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                startMexer(async () => {
                  const r = await desativarMfaDaConta();
                  if (!r.ok && r.provarCodigo) {
                    window.location.href = "/login/mfa?next=/app/settings/security";
                    return;
                  }
                  if (!r.ok) {
                    toast.error(t(r.erro));
                    return;
                  }
                  toast.success(t("Verificação desligada."));
                  window.location.reload();
                });
              }}
            >
              {t("Desligar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
