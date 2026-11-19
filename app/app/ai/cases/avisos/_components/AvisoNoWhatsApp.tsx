"use client";
/**
 * "AVISO NO WHATSAPP" — a tela que liga o recurso, prova que ele funciona e diz
 * quando ele NÃO vai disparar.
 *
 * ## As três coisas que esta tela faz, nesta ordem
 *
 * 1. **Diz o estado efetivo** (`AlertasDoAviso`): onze situações em que a
 *    configuração é aceita e nenhum aviso chega. Elas vêm antes do formulário
 *    de propósito — ler "seus números não servem para isso" depois de preencher
 *    tudo é a definição de tela que não avisou.
 * 2. **Salva pelo RPC**, que é quem faz as sete guardas na mesma transação — e
 *    **remove** pelo `DELETE`, a ação que devolve o número à ingestão normal
 *    (issue #3338). As duas são coisas diferentes de propósito: desligar o
 *    switch PRESERVA o número e ele continua interno (o que chega dele não vira
 *    atendimento), remover apaga a configuração e o número volta a ser atendido.
 * 3. **Manda um aviso de teste de verdade**, com o preço escrito antes do
 *    clique: ele gasta uma mensagem do número.
 *
 * ## O seletor filtra por CAPACIDADE, nunca por provedor
 *
 * A lista só oferece conexões com `aceitaMensagemLivre`, e essa resposta vem
 * resolvida de `lib/channels/`. Esta tela não sabe — e não pode saber — o nome
 * de nenhum provedor: `pnpm lint:channels` reprova, inclusive em comentário.
 *
 * ## `aviso_numero_de_cliente` é uma PERGUNTA
 *
 * O número de aviso vira interno: tudo o que chegar dele para de virar
 * atendimento. Se ele já é um cliente, confirmar significa que as mensagens
 * dessa pessoa somem do CRM. O RPC recusa uma vez; a tela mostra a consequência
 * e reenvia com a confirmação. Não é um modal: um modal é lido como obstáculo e
 * despachado com um clique, e este é o único aviso da tela que apaga
 * atendimento.
 */
import { useState } from "react";
import { toast } from "sonner";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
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
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { usePaisDaOrgAtiva } from "@/hooks/auth/AuthProvider";
import { perfilDoPais } from "@/lib/legal/perfil-do-pais";
import {
  useAvisoDeCaso,
  useRemoverAvisoDeCaso,
  useSalvarAvisoDeCaso,
  useTestarAvisoDeCaso,
  type EstadoDoAviso,
} from "@/hooks/ai/useAvisoDeCaso";
import { ApiError } from "@/lib/api/types";
import { telefoneParaLer } from "@/lib/channels/phone-variants";
import { normalizarTelefoneDeAviso, telefoneDeAvisoValido } from "@/lib/escalacao/estado-do-aviso";
import { FRASE_DO_ERRO_DO_AVISO } from "@/lib/escalacao/vocabulario-do-aviso";
import { CheckCircle, PaperPlaneTilt, WarningOctagon } from "@/lib/ui/icons";

import { AlertasDoAviso } from "./AlertasDoAviso";
import { EntregasDoAviso } from "./EntregasDoAviso";

/** Rótulo de campo do formulário em corpo forte, como no desenho. */
const ROTULO_DO_CAMPO = "text-[15px] font-medium lg:text-sm";

/**
 * O número no campo: "+55 (11) 99999-8888" quando é um celular do Brasil
 * completo (13 dígitos, com o nono), e o que a pessoa digitou enquanto não é.
 * Só o celular completo: com 12 dígitos a leitura canônica acrescentaria o
 * nono dígito, e o campo mostraria um número diferente do que vai ser salvo.
 * Fora do Brasil o campo segue "+ e dígitos" (ver `normalizarTelefoneDeAviso`).
 */
function telefoneNoCampo(gravado: string): string {
  if (!/^\+55\d{11}$/.test(gravado)) return gravado;
  const lido = telefoneParaLer(gravado);
  return lido.startsWith("(") ? `+55 ${lido}` : gravado;
}

/**
 * As duas recusas do teste que NÃO são código de entrega.
 *
 * `espacamento` não existe no vocabulário da tabela de propósito (no motor ele
 * vira adiamento e some), mas aqui há alguém olhando a tela esperando resposta.
 */
const FRASE_EXTRA_DO_TESTE = {
  espacamento:
    "Este número mandou uma mensagem agora há pouco. O WhatsApp exige um intervalo entre elas — tente de novo em alguns segundos.",
} as const;

const RASCUNHO_VAZIO = {
  canal: "",
  telefone: "",
  rotulo: "",
  ligado: false,
  respostaWhatsappHabilitada: false,
};
type Rascunho = typeof RASCUNHO_VAZIO;

function rascunhoDoEstado(estado: EstadoDoAviso | undefined): Rascunho {
  if (!estado?.config) return RASCUNHO_VAZIO;
  return {
    canal: estado.config.channel_session_id ?? "",
    telefone: estado.config.telefone,
    rotulo: estado.config.rotulo ?? "",
    ligado: estado.config.ligado,
    respostaWhatsappHabilitada: estado.config.resposta_whatsapp_habilitada,
  };
}

export function AvisoNoWhatsApp() {
  const t = useT();
  const { data: estado, isLoading, error } = useAvisoDeCaso();

  if (isLoading) {
    return (
      // Os dois cartões na altura do que vai chegar: o formulário e o registro.
      <div
        aria-busy
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]"
      >
        <div className="ds-esqueleto h-[620px] rounded-xl" />
        <div className="ds-esqueleto h-[320px] rounded-xl" />
      </div>
    );
  }

  if (error || !estado) {
    return (
      <Card role="alert" className="flex items-start gap-3 p-4 sm:p-5">
        <WarningOctagon className="mt-0.5 h-5 w-5 shrink-0 text-destructive" weight="duotone" />
        <p className="text-[15px] leading-snug lg:text-sm">
          {t(
            "Não foi possível abrir esta tela agora. Atualize a página; se continuar, avise quem instalou o sistema.",
          )}
        </p>
      </Card>
    );
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="flex min-w-0 flex-col gap-4">
        {/* Só o que TRAVA o interruptor fica antes do formulário: é o motivo
            de ele não ligar, e a pessoa precisa lê-lo antes de tentar. */}
        <AlertasDoAviso avisos={estado.avisos.filter((a) => a.bloqueia)} />

        {/* ⚠️ `key` e não `useEffect`: o formulário é CONTROLADO, e preenchê-lo de
            dentro de um efeito é `setState` em cascata (o ESLint do projeto acusa,
            com razão). Com a chave, ele nasce já preenchido a partir do servidor e
            RENASCE quando o servidor confirma uma gravação — que é exatamente
            quando o rascunho deve ser descartado. Enquanto ninguém salva, o que a
            pessoa está digitando não é atropelado por nenhuma re-consulta. */}
        <FormularioDoAviso
          key={estado.config?.atualizado_em ?? "sem-configuracao"}
          estado={estado}
        />

        {/* Os alertas que só informam vêm DEPOIS do formulário (desenho): antes
            dele, eles tomavam a primeira tela e nenhum campo aparecia no
            celular. */}
        <AlertasDoAviso
          avisos={estado.avisos.filter((a) => !a.bloqueia)}
          testid="alertas-do-aviso-depois"
        />

        {/* F1 da revisão: o aviso sai na ABERTURA do caso e não se repete. Sem esta
            frase, a equipe conclui que o sistema parou de avisar quando o cliente
            responde — e passa a não confiar no que chega. */}
        <p className="px-1 text-xs text-muted-foreground">
          {t(
            "O aviso sai quando a IA abre o caso. Quando o cliente responde e o caso volta a esperar você, o aviso não se repete: acompanhe pela tela de Alertas.",
          )}
        </p>
      </div>

      <EntregasDoAviso entregas={estado.entregas} laco={estado.laco} />
    </div>
  );
}

/**
 * O formulário — montado só quando há estado, e reiniciado por `key` a cada
 * gravação confirmada. Ver o comentário na chave acima.
 */
function FormularioDoAviso({ estado }: { estado: EstadoDoAviso }) {
  const t = useT();
  const telefoneExemplo = useTelefoneExemplo();
  const noBrasil = perfilDoPais(usePaisDaOrgAtiva()).codigo === "BR";
  const salvar = useSalvarAvisoDeCaso();
  const testar = useTestarAvisoDeCaso();
  const remover = useRemoverAvisoDeCaso();

  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoDoEstado(estado));
  /** A pergunta do número que já é cliente. `null` = não foi feita. */
  const [confirmarContato, setConfirmarContato] = useState<string | null>(null);
  /**
   * A confirmação da REMOÇÃO. Estado próprio, e não o `confirmarContato`: uma é
   * sobre um número que vai ENTRAR (e pode ser cancelada escolhendo outro), a
   * outra sobre a configuração que vai SAIR. Compartilhar as duas faria a
   * primeira pergunta reagir ao clique da segunda.
   */
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);

  const oferecidas = estado.conexoes.filter((c) => c.aceitaMensagemLivre);
  const telefoneOk = telefoneDeAvisoValido(rascunho.telefone);
  const podeSalvar = rascunho.canal !== "" && telefoneOk && !salvar.isPending;
  /**
   * O switch, e por que ele NÃO é `estado.pode_ligar` sozinho nem um `||` com o
   * rascunho.
   *
   * `pode_ligar` responde sobre o que está SALVO; o rascunho é o que a pessoa
   * está digitando agora, e ela precisa conseguir ligar junto com a primeira
   * gravação. Mas as duas condições não são alternativas: um `||` destravaria o
   * switch assim que houvesse conexão e número **mesmo sem endereço público** —
   * e aí o aviso nasceria ligado com um link que não abre nada, que é
   * exatamente o que o estado bloqueante existe para impedir.
   *
   * Então: o veto do servidor (endereço público) vale SEMPRE, e sobre ele o
   * rascunho precisa ter uma conexão que serve e um número completo.
   */
  const semEnderecoPublico = estado.avisos.some((a) => a.codigo === "sem_endereco_publico");
  const canalServe = oferecidas.some((c) => c.id === rascunho.canal);
  const podeLigar = !semEnderecoPublico && canalServe && telefoneOk;
  const jaSalvo = Boolean(estado.config?.channel_session_id);

  async function enviar(confirma: boolean) {
    try {
      await salvar.mutateAsync({
        channel_session_id: rascunho.canal,
        telefone: rascunho.telefone,
        rotulo: rascunho.rotulo.trim() === "" ? null : rascunho.rotulo.trim(),
        ligado: rascunho.ligado,
        resposta_whatsapp_habilitada: rascunho.respostaWhatsappHabilitada,
        ...(confirma ? { confirma_contato: true } : {}),
      });
      setConfirmarContato(null);
      toast.success(t("Aviso salvo."));
    } catch (erro) {
      if (erro instanceof ApiError && erro.code === "aviso_numero_de_cliente") {
        setConfirmarContato(erro.message);
        return;
      }
      toast.error(
        erro instanceof ApiError
          ? erro.message
          : t("Não foi possível salvar o aviso. Tente de novo."),
      );
    }
  }

  async function mandarTeste() {
    try {
      const r = await testar.mutateAsync();
      if (r.enviado) {
        toast.success(t("Aviso de teste enviado. Confira o WhatsApp desse número."));
        return;
      }
      const codigo = r.codigo;
      const frase =
        codigo && codigo in FRASE_EXTRA_DO_TESTE
          ? FRASE_EXTRA_DO_TESTE[codigo as keyof typeof FRASE_EXTRA_DO_TESTE]
          : codigo && codigo in FRASE_DO_ERRO_DO_AVISO
            ? FRASE_DO_ERRO_DO_AVISO[codigo as keyof typeof FRASE_DO_ERRO_DO_AVISO]
            : null;
      toast.error(frase ? t(frase) : t("O aviso de teste não saiu."));
    } catch (erro) {
      toast.error(
        erro instanceof ApiError ? erro.message : t("Não foi possível mandar o teste agora."),
      );
    }
  }

  async function removerDestinatario() {
    try {
      await remover.mutateAsync();
      setConfirmarRemocao(false);
      toast.success(t("Destinatário removido."));
    } catch (erro) {
      toast.error(
        erro instanceof ApiError
          ? erro.message
          : t("Não foi possível remover o destinatário. Tente de novo."),
      );
    }
  }

  return (
    <Card className="flex flex-col gap-5 p-4 sm:p-5">
      {/* O botão principal da tela mora no cabeçalho da casca. */}
      <NoCabecalho>
        <Button onClick={() => void enviar(false)} disabled={!podeSalvar}>
          {salvar.isPending ? t("Salvando…") : t("Salvar")}
        </Button>
      </NoCabecalho>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="conexao" className={ROTULO_DO_CAMPO}>
          {t("Número que envia os avisos")}
        </Label>
        <Select
          value={rascunho.canal}
          onValueChange={(v) => setRascunho((r) => ({ ...r, canal: v }))}
          disabled={oferecidas.length === 0}
        >
          <SelectTrigger id="conexao" className="w-full">
            <SelectValue placeholder={t("Escolha um número conectado")} />
          </SelectTrigger>
          <SelectContent>
            {oferecidas.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {t("Só aparecem aqui os números que conseguem mandar uma mensagem a qualquer hora.")}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="telefone" className={ROTULO_DO_CAMPO}>
          {t("Número que recebe os avisos")}
        </Label>
        {/* O rascunho guarda o formato de gravação (+5511999998888); o campo
            mostra o número com máscara quando ele está completo. Digitar por
            cima volta a normalizar, então a máscara não muda o que é salvo. */}
        <Input
          id="telefone"
          inputMode="tel"
          className="w-full"
          placeholder={telefoneExemplo}
          value={telefoneNoCampo(rascunho.telefone)}
          onChange={(e) =>
            setRascunho((r) => ({ ...r, telefone: normalizarTelefoneDeAviso(e.target.value) }))
          }
          aria-invalid={rascunho.telefone !== "" && !telefoneOk}
        />
        <p className="text-xs text-muted-foreground">
          {/* A explicação brasileira fica para o Brasil; fora dele, o exemplo do país da organização. */}
          {noBrasil
            ? t("Comece pelo código do país. Um celular do Brasil fica assim: +55, DDD e o número.")
            : t("Comece pelo código do país, por exemplo {exemplo}.").replace(
                "{exemplo}",
                () => telefoneExemplo,
              )}
        </p>
        {rascunho.telefone !== "" && !telefoneOk ? (
          <p className="text-xs text-destructive" data-testid="telefone-invalido">
            {t("Esse número ainda não está completo.")}
          </p>
        ) : null}
      </div>

      {/* Separado por um fio, sem caixa cinza dentro do cartão branco. */}
      <div className="flex items-start gap-3 border-t border-border pt-4">
        <Switch
          id="resposta-whatsapp-habilitada"
          checked={rascunho.respostaWhatsappHabilitada}
          disabled={!jaSalvo || salvar.isPending}
          onCheckedChange={(v) => setRascunho((r) => ({ ...r, respostaWhatsappHabilitada: v }))}
          aria-label={t("Responder casos por este WhatsApp")}
        />
        <div className="space-y-1">
          <Label htmlFor="resposta-whatsapp-habilitada" className="text-sm font-medium">
            {t("Responder casos por este WhatsApp")}
          </Label>
          <p className="text-xs text-muted-foreground">
            {t(
              "Permite usar RESPONDER ou PERGUNTAR no número que recebe os avisos. Desligado por padrão.",
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="rotulo" className={ROTULO_DO_CAMPO}>
          {t("Como chamar esse número (opcional)")}
        </Label>
        <Input
          id="rotulo"
          className="w-full"
          maxLength={60}
          placeholder={t("Plantão da Ana")}
          value={rascunho.rotulo}
          onChange={(e) => setRascunho((r) => ({ ...r, rotulo: e.target.value }))}
        />
      </div>

      {/* Separado por um fio, sem caixa cinza dentro do cartão branco. */}
      <div className="flex items-start gap-3 border-t border-border pt-4">
        <Switch
          id="ligado"
          checked={rascunho.ligado}
          disabled={!podeLigar}
          onCheckedChange={(v) => setRascunho((r) => ({ ...r, ligado: v }))}
          aria-label={t("Receber avisos no WhatsApp")}
        />
        <div className="space-y-1">
          <Label htmlFor="ligado" className="text-sm font-medium">
            {t("Receber avisos no WhatsApp")}
          </Label>
          <p className="text-xs text-muted-foreground">
            {t(
              "O aviso sai na hora, inclusive fora do horário comercial — sua equipe não é cliente.",
            )}
          </p>
        </div>
      </div>

      {/* O "Salvar" mora no cabeçalho, longe daqui: desligado, ele diz por quê
          perto do que falta preencher. */}
      {!podeSalvar && !salvar.isPending ? (
        <p className="-mt-2 text-xs text-muted-foreground" data-testid="por-que-nao-salva">
          {rascunho.canal === ""
            ? t("Escolha um número conectado para salvar.")
            : t("Preencha o número que recebe os avisos para salvar.")}
        </p>
      ) : null}

      {confirmarContato ? (
        <div
          className="flex flex-col gap-2 rounded-xl bg-error-bg p-4"
          data-testid="confirmar-numero-de-cliente"
        >
          <p className="text-sm font-medium">{confirmarContato}</p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Esse número passa a ser só da equipe: o que ele mandar deixa de virar atendimento.",
            )}
          </p>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" onClick={() => void enviar(true)}>
              {t("Usar mesmo assim")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmarContato(null)}>
              {t("Escolher outro número")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          onClick={() => void mandarTeste()}
          disabled={!jaSalvo || testar.isPending}
        >
          <PaperPlaneTilt className="mr-2 h-4 w-4" />
          {testar.isPending ? t("Enviando…") : t("Enviar aviso de teste")}
        </Button>
        {testar.data?.enviado ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <CheckCircle className="h-4 w-4" weight="duotone" />
            {t("Enviado para")} {testar.data.destinoMascarado}
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "O teste manda uma mensagem de verdade e conta no limite diário desse número. Salve antes de testar.",
        )}
      </p>

      {/* ── A REMOÇÃO DO DESTINATÁRIO (issue #3338) ────────────────────────
          No FIM do cartão, e não ao lado de Salvar: uma ação que apaga a
          configuração não pode ficar a um clique de distância de quem só queria
          salvar. Só aparece com configuração SALVA — antes disso não há
          destinatário para remover, e um botão que não faz nada ensina a não
          confiar nos botões. */}
      {jaSalvo ? (
        confirmarRemocao ? (
          <div
            className="flex flex-col gap-2 rounded-xl bg-error-bg p-4"
            data-testid="confirmar-remocao"
          >
            <p className="text-sm font-medium">{t("Remover o destinatário dos avisos?")}</p>
            <p className="text-xs text-muted-foreground">
              {t(
                "A configuração de avisos é apagada e este número volta a ser um número comum: o que ele mandar passa a virar atendimento no Inbox. O histórico de entregas desta tela continua aqui.",
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(
                'Também param de sair, até você cadastrar um número de novo: os avisos da Agenda que usam o mesmo número dos casos e as automações com a ação "Mensagem para a equipe".',
              )}
            </p>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => void removerDestinatario()}
                disabled={remover.isPending}
              >
                {remover.isPending ? t("Removendo…") : t("Remover destinatário")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmarRemocao(false)}
                disabled={remover.isPending}
              >
                {t("Manter")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1 border-t border-border pt-4">
            <Button
              variant="ghost"
              size="sm"
              className="self-start text-destructive"
              onClick={() => setConfirmarRemocao(true)}
            >
              {t("Remover destinatário")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t(
                "Diferente de desligar os avisos: aqui o número sai da configuração e volta a entrar no Inbox.",
              )}
            </p>
          </div>
        )
      ) : null}
    </Card>
  );
}
