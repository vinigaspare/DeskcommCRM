"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import { useT } from "@/hooks/i18n/useT";
import { useState } from "react";
import { format } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CaretLeft,
  ChatCircle,
  DotsThree,
  LockOpen,
  PencilSimple,
  Plus,
  ShieldCheck,
  WhatsappLogo,
} from "@/lib/ui/icons";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { NewContactDialog } from "@/components/contacts/NewContactDialog";
import { Card } from "@/components/ui/card";
import { FichasDoModulo } from "@/components/modulos/FichasDoModulo";
import { ChipDeEtiqueta } from "@/components/tags/ChipDeEtiqueta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { SeloDaOrigem, nomeDaOrigem } from "@/components/contacts/SeloDaOrigem";
import { useConversasDoCliente } from "@/components/contacts/dados-da-ficha";
import { useConversaNovaComEscolhaDeCanal } from "@/components/channels/SeletorDeCanalParaConversa";
import { ordenarConversas } from "@/lib/nautilus/ficha";
import { useContact } from "@/hooks/contacts/useContact";
import { useUnblockContact } from "@/hooks/contacts/useUnblockContact";
import {
  useMarkPersonalContact,
  useUnmarkPersonalContact,
} from "@/hooks/contacts/usePersonalContact";
import {
  useMarkAlwaysHumanContact,
  useUnmarkAlwaysHumanContact,
} from "@/hooks/contacts/useAlwaysHumanContact";
import { useHierarquiaDoAnuncio } from "@/hooks/contacts/useHierarquiaDoAnuncio";
import { useContactTagVocabulary } from "@/hooks/contacts/useContactTagVocabulary";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useDefaultPipeline } from "@/hooks/pipelines/useDefaultPipeline";
import { camposDoFunil, camposPorEscopo } from "@/lib/leads/campos-do-funil";
import { canonicalTagsDoFunil } from "@/lib/contacts/etiquetas";
import { ROLE_RANK, roleAtLeast } from "@/lib/auth/types";
import { EditContactDialog } from "@/components/contacts/EditContactDialog";
import { JuntarComOutraFicha } from "@/components/contacts/JuntarComOutraFicha";
import { CartaoDaCarteira } from "@/components/contacts/CartaoDaCarteira";
import { AnonymizeDialog } from "@/components/contacts/AnonymizeDialog";
import { PropostasDeDado } from "@/components/contacts/PropostasDeDado";
import { RoteirosDoContato } from "@/components/contacts/RoteirosDoContato";
import { UltimasComprasDoContato } from "@/components/contacts/UltimasCompras";
import { CorpoDaFicha } from "@/components/nautilus/FichaUnica";
import { AcaoRedonda, TITULO_DE_SECAO_DA_FICHA } from "@/components/nautilus/PecasDaFicha";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";
import { origemDoContato } from "@/lib/leads/origem-do-contato";
import { telefoneParaLer } from "@/lib/channels/phone-variants";
import { DialButton } from "@/components/voice/DialButton";
import type { Contact } from "@/lib/types/contacts";
import { ListaDeLinks } from "@/components/contacts/ListaDeLinks";
import { linksParaExibir } from "@/lib/leads/links-de-contato";

interface Props {
  contactId: string;
  /** Painéis de módulo de dados que declaram referência a contato. Resolvido no servidor. */
  paineisDeModulo?: { modulo: string; objeto: string }[];
}

/**
 * Um nível da origem, ou nada.
 *
 * Escondido quando não há valor, em vez de mostrar "—": quatro travessões
 * seguidos leem como cadastro quebrado, e não como "este contato não veio de
 * campanha". O rótulo chega já traduzido porque `t()` com argumento não literal
 * escapa do guardião de espanhol.
 */
function NivelDaOrigem({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  if (!valor) return null;
  return (
    <div className={LINHA}>
      <dt className={ROTULO}>{rotulo}</dt>
      <dd className={VALOR}>{valor}</dd>
    </div>
  );
}

/**
 * A linha da lista "Dados" (base E): o rótulo à esquerda, em cinza, e o valor ao
 * lado, com um fio entre as linhas. Na coluna estreita o valor quebra em vez de
 * cortar: nome, e-mail e endereço são o que a tela existe para mostrar.
 */
// 9rem e `py-1.5` (revisão de 18/11/2026): com 7,5rem "Data de nascimento"
// quebrava em duas linhas, e a linha media 50px contra 34px no desenho.
const LINHA = "grid grid-cols-[9rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 py-1.5";
const ROTULO = "text-[13px] leading-snug text-muted-foreground";
const VALOR = "min-w-0 break-words text-[15px] leading-snug text-foreground lg:text-sm";

/**
 * Rótulos do tipo e do WhatsApp de um telefone (Spec 31, B1). Cada ramo traz o
 * `t("...")` LITERAL: o guardião de espanhol só enxerga texto escrito na tela, e
 * `t(variavel)` escapa dele.
 */
function textoDoTipoDoTelefone(
  tipo: string | null | undefined,
  t: (texto: string) => string,
): string | null {
  if (tipo === "fixo") return t("Fixo");
  if (tipo === "celular") return t("Celular");
  if (tipo === "outro") return t("Outro");
  return null;
}

function textoDoWhatsappDoTelefone(
  whatsapp: string | null | undefined,
  t: (texto: string) => string,
): string | null {
  if (whatsapp === "sim") return t("Tem WhatsApp");
  if (whatsapp === "nao") return t("Sem WhatsApp");
  if (whatsapp === "nao_sei") return t("WhatsApp: não sabemos");
  return null;
}

/**
 * O bloco "Telefones" da ficha (Spec 31, B1), SÓ LEITURA: o principal e cada
 * extra, com tipo, WhatsApp, rótulo e, quando a fusão trouxe o número, a origem.
 * Editar é a próxima entrega (B2). Só aparece com extra; sem extra a ficha segue
 * como hoje, com o tipo ao lado do número.
 */
function BlocoDeTelefones({ contato, t }: { contato: Contact; t: (texto: string) => string }) {
  const extras = contato.additional_phones ?? [];
  return (
    <div className={LINHA}>
      <dt className={ROTULO}>{t("Telefones")}</dt>
      <dd className={VALOR}>
        <ul className="flex flex-col gap-2">
          {contato.phone_number && (
            <li className="flex flex-wrap items-center gap-2">
              <span>{telefoneParaLer(contato.phone_number)}</span>
              <Badge variant="secondary">{t("Principal")}</Badge>
              {textoDoTipoDoTelefone(contato.phone_type, t) && (
                <span className="text-xs text-muted-foreground">
                  {textoDoTipoDoTelefone(contato.phone_type, t)}
                </span>
              )}
              {textoDoWhatsappDoTelefone(contato.phone_whatsapp, t) && (
                <span className="text-xs text-muted-foreground">
                  {textoDoWhatsappDoTelefone(contato.phone_whatsapp, t)}
                </span>
              )}
            </li>
          )}
          {extras.map((extra) => (
            <li key={extra.phone_number} className="flex flex-wrap items-center gap-2">
              <span>{telefoneParaLer(extra.phone_number)}</span>
              {textoDoTipoDoTelefone(extra.type, t) && (
                <span className="text-xs text-muted-foreground">
                  {textoDoTipoDoTelefone(extra.type, t)}
                </span>
              )}
              {textoDoWhatsappDoTelefone(extra.whatsapp, t) && (
                <span className="text-xs text-muted-foreground">
                  {textoDoWhatsappDoTelefone(extra.whatsapp, t)}
                </span>
              )}
              {extra.label && <span className="text-xs text-muted-foreground">{extra.label}</span>}
              {extra.origin === "fusao" && (
                <span className="text-xs text-muted-foreground">
                  {t("Veio da junção de fichas")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

/** A volta para a lista, no lugar da trilha: "‹ Contatos". O texto chega traduzido. */
function VoltarParaContatos({ rotulo }: { rotulo: string }) {
  return (
    <Link
      href="/app/contacts"
      className="inline-flex min-h-11 items-center gap-1 rounded-full pr-2 text-[15px] font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-8 lg:text-sm"
    >
      <CaretLeft size={14} weight="bold" aria-hidden />
      {rotulo}
    </Link>
  );
}

export function ContactDetailClient({ contactId, paineisDeModulo = [] }: Props) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const q = useContact(contactId);
  const { user, activeOrg } = useAuth();
  const clientesLigado = activeOrg?.cliente_pela_agenda === true;
  // As DEFINIÇÕES continuam no funil (`crm_pipelines.settings.fields[]`) — só o
  // VALOR mora no contato. `camposDoFunil` é o mesmo leitor que o Kanban usa.
  const pipelineQuery = useDefaultPipeline(Boolean(activeOrg));
  // As duas fontes do autocompletar de etiquetas (issue #2732). Os dois hooks
  // ficam ANTES dos early returns pelo mesmo motivo do `desbloquear` abaixo:
  // chamá-los depois mudaria a ordem dos hooks entre renderizações.
  const vocabularioDeEtiquetas = useContactTagVocabulary(activeOrg?.orgId ?? null);
  const canonicalTags = canonicalTagsDoFunil(pipelineQuery.data?.pipeline.settings ?? null);
  const [editOpen, setEditOpen] = useState(false);
  const [anonOpen, setAnonOpen] = useState(false);
  // Juntar com outra ficha (spec 31, PR A): gestor, mesmo gate da fusão. Fica
  // antes dos early returns pelo mesmo motivo dos hooks acima.
  const podeJuntar = roleAtLeast(activeOrg?.role, "manager");
  const [juntarOpen, setJuntarOpen] = useState(false);
  // Base E: "Adicionar contato" segue no cabeçalho também na ficha, como no
  // desenho aprovado (revisão de 18/11/2026); o lado direito ficava vazio.
  const [novoOpen, setNovoOpen] = useState(false);
  // Desfazer o descadastro é o override da regra W-02 — só admin, e auditado.
  // O hook fica ANTES dos early returns: chamá-lo depois mudaria a ordem dos
  // hooks entre renderizações e o React reprova.
  const desbloquear = useUnblockContact(contactId);
  // Marcar/desmarcar pessoal (spec 21, etapa 15): os hooks ficam aqui pelo
  // mesmo motivo do `desbloquear` acima.
  const marcarPessoal = useMarkPersonalContact(contactId);
  const desmarcarPessoal = useUnmarkPersonalContact(contactId);
  // A marca PERMANENTE "sempre atendimento humano" (issue 2379). Os hooks
  // ficam aqui pelos MESMOS motivos dos de pessoal: ordem de hooks estável e
  // efeito que o Inbox enxerga.
  const marcarSempreHumano = useMarkAlwaysHumanContact(contactId);
  const desmarcarSempreHumano = useUnmarkAlwaysHumanContact(contactId);
  // Nautilus: a ficha é uma página só (sem abas). O topo mostra em botões
  // redondos o que se faz com a pessoa (chamar, conversar, editar); o resto
  // (bloqueio, pessoal, sempre humano, juntar) abre embaixo com "Mais".
  const [maisAcoesAbertas, setMaisAcoesAbertas] = useState(false);

  /*
    Pede o nome da campanha SÓ quando há um anúncio e ainda não há nome.

    Quem chegou pelo site já trouxe os nomes na URL, e quem já foi resolvido uma
    vez tem `campaign_name` no metadata — nos dois casos, perguntar à plataforma
    gastaria cota para receber o que já está na tela. Cota é o recurso escasso
    desta conta, não latência.

    Derivado de `q.data` e não de `contact` porque hook não pode ficar depois de
    um `return` condicional — e os dois `if` de carregamento vêm logo abaixo.
  */
  const metadataDoContato = (q.data?.data.source_metadata ?? {}) as Record<string, unknown>;
  const temAnuncio =
    typeof metadataDoContato.ad_id === "string" && metadataDoContato.ad_id.trim() !== "";
  const jaTemNome = typeof metadataDoContato.campaign_name === "string";
  const hierarquia = useHierarquiaDoAnuncio(contactId, temAnuncio && !jaTemNome);
  // Base E: o cabeçalho mostra o canal da conversa mais recente (o selo do
  // avatar) e a porta para ela. A leitura é a MESMA da seção "Conversas" do
  // corpo da ficha (mesma chave de cache), então não há segunda requisição.
  const conversasDoContato = useConversasDoCliente(contactId);
  const router = useRouter();
  const {
    iniciarConversa,
    abrindo: abrindoConversa,
    seletor: seletorDeCanal,
  } = useConversaNovaComEscolhaDeCanal({
    aoAbrir: (conversationId) => router.push(`/app/inbox?id=${conversationId}`),
  });

  if (q.isLoading) {
    // O esqueleto tem a forma da ficha (cabeçalho, quatro números e as colunas),
    // para a tela não pular quando o contato chega.
    return (
      <div className="space-y-4" aria-busy>
        <div className="ds-esqueleto h-5 w-24 rounded-full" />
        <div className="ds-esqueleto h-[300px] w-full rounded-xl md:h-[128px]" />
        <div className="hidden gap-3 md:grid md:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="ds-esqueleto h-[76px] rounded-xl" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
          <div className="ds-esqueleto h-96 rounded-xl" />
          <div className="ds-esqueleto h-96 rounded-xl" />
        </div>
      </div>
    );
  }

  if (q.isError || !q.data) {
    return (
      <div className="space-y-4">
        <VoltarParaContatos rotulo={t("Contatos")} />
        <Card className="p-6 text-center">
          <p className="text-sm text-error-fg">{t("Erro ao carregar contato.")}</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => void q.refetch()}>
            {t("Tentar novamente")}
          </Button>
        </Card>
      </div>
    );
  }

  const contact = q.data.data;
  const linksDoContato = linksParaExibir(contact.custom_fields);
  const isAdmin =
    (user.is_platform_admin && !user.support) ||
    (activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin);
  // Gerente e dono marcam/desmarcam pessoal (spec 21, decisão 1, D3) — e este
  // gate fica LADO A LADO com o `isAdmin` do desbloquear, cada um com seu
  // motivo: desfazer descadastro reabre um canal que o cliente fechou (só
  // admin, LGPD); pessoal é decisão operacional (gerente pode).
  const podeMarcarPessoal =
    (user.is_platform_admin && !user.support) ||
    (activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager);

  // Uma decisão, um lugar (lib/contacts/rotulo-do-contato.ts). Esta tela era
  // uma das DUAS que ignoravam o telefone: contato com número e sem nome
  // aparecia como "Sem nome" aqui e com o número no inbox.
  const displayName = rotuloParaAEquipe(contact, t);

  // Os quatro níveis que quem opera tráfego lê. O jsonb já os recebia dos dois
  // caminhos de entrada — site e clique-para-WhatsApp — e nenhuma tela o abria.
  //
  // O que a plataforma respondeu entra COMO SE fosse metadata, e não como um
  // segundo caminho na tela: as três chaves resolvidas (`campaign_name`,
  // `adset_name`, `ad_name`) são exatamente as que `origemDoContato` já lê, no
  // degrau abaixo da UTM. Uma regra de precedência só, e ela já estava escrita.
  const origem = origemDoContato(
    hierarquia.data
      ? { ...(contact.source_metadata ?? {}), ...hierarquia.data }
      : contact.source_metadata,
    contact.source,
  );

  // A conversa mais recente: dá o selo do canal no avatar e a porta do cabeçalho.
  // `Array.isArray`: a leitura é de outra rota, e uma resposta fora do formato
  // não pode derrubar a ficha inteira por causa de um selo no avatar.
  const conversaRecente =
    ordenarConversas(Array.isArray(conversasDoContato.data) ? conversasDoContato.data : [])[0] ??
    null;

  // Quem pode agir sobre o contato pelo topo: ninguém com a ficha anonimizada, e
  // nem o suporte só de leitura.
  const podeAgir = !contact.is_anonymized && user.support?.access_mode !== "support_readonly";
  // "Mais" só aparece quando há o que abrir.
  const temMaisAcoes = Boolean((contact.is_blocked && isAdmin) || podeMarcarPessoal || podeJuntar);

  // A CONVERSA: a mais recente quando existe; senão, começa uma pelo telefone,
  // com o mesmo caminho da linha da lista de contatos. Pelo telefone a conversa
  // nova é de WhatsApp; a que já existe diz o próprio canal.
  const conversaEhWhatsapp = !conversaRecente || conversaRecente.channel === "whatsapp";
  const rotuloDaConversa = conversaEhWhatsapp ? t("WhatsApp") : t("Conversa");
  const iconeDaConversa = conversaEhWhatsapp ? (
    <WhatsappLogo weight="regular" className="text-canal-whatsapp" />
  ) : (
    <ChatCircle weight="regular" className="text-foreground" />
  );
  const iniciar = () =>
    void iniciarConversa({ contact_id: contactId, phone_number: contact.phone_number as string });
  const acaoDaConversa = conversaRecente ? (
    <AcaoRedonda
      href={`/app/inbox?id=${conversaRecente.id}`}
      icone={iconeDaConversa}
      rotulo={rotuloDaConversa}
      aria-label={`${t("Abrir conversa")}: ${rotuloDaConversa}`}
    />
  ) : contact.phone_number && !conversasDoContato.isLoading ? (
    <AcaoRedonda
      icone={iconeDaConversa}
      rotulo={rotuloDaConversa}
      aria-label={`${t("Iniciar conversa")}: ${rotuloDaConversa}`}
      disabled={abrindoConversa}
      onClick={iniciar}
    />
  ) : null;
  // O estado vazio de "Conversas" oferece a mesma porta (DESIGN.md 9: ícone,
  // frase e a ação que resolve).
  const acaoSemConversa =
    podeAgir && contact.phone_number ? (
      <Button variant="outline" size="sm" disabled={abrindoConversa} onClick={iniciar}>
        <ChatCircle size={14} weight="bold" aria-hidden />
        <span>{t("Iniciar conversa")}</span>
      </Button>
    ) : undefined;

  // O que a ficha diz da pessoa, na coluna ao lado.
  const visaoGeral = (
    <>
      <Card className="p-4 sm:p-5">
        <h3 className={TITULO_DE_SECAO_DA_FICHA}>{t("Dados")}</h3>
        <dl className="mt-1 divide-y divide-border">
          <div className={LINHA}>
            <dt className={ROTULO}>{t("Nome")}</dt>
            <dd className={VALOR}>{contact.name ?? "—"}</dd>
          </div>
          {/* O nome que a pessoa usa no WhatsApp só aparece quando diz algo a
              mais: vazio ou igual ao nome, a linha repetiria o de cima. */}
          {contact.display_name && contact.display_name !== contact.name && (
            <div className={LINHA}>
              <dt className={ROTULO}>{t("Nome")} · WhatsApp</dt>
              <dd className={VALOR}>{contact.display_name}</dd>
            </div>
          )}
          {contact.address_book_name && (
            <div className={LINHA}>
              {/* Só a equipe vê: nenhuma mensagem usa este nome (PR #2439). */}
              <dt className={ROTULO}>{t("Nome na agenda do celular")}</dt>
              <dd className={VALOR}>{contact.address_book_name}</dd>
              <p className="col-start-2 text-xs text-muted-foreground">
                {t("Só a equipe vê. Para usar em mensagens, copie para o nome.")}
              </p>
            </div>
          )}
          <div className={LINHA}>
            <dt className={ROTULO}>{t("E-mail")}</dt>
            <dd className={VALOR}>{contact.email ?? "—"}</dd>
          </div>
          {/*
            Com telefone extra, o bloco lista o principal e os extras (Spec 31,
            B1). Sem extra, a linha segue como hoje; o tipo do número vai ao lado.
          */}
          {contact.additional_phones && contact.additional_phones.length > 0 ? (
            <BlocoDeTelefones contato={contact} t={t} />
          ) : (
            <div className={LINHA}>
              <dt className={ROTULO}>{t("Telefone")}</dt>
              <dd className={VALOR}>
                {/* O número e o tipo não quebram no meio: com `break-words` na
                    coluna estreita, "Celular" saía partido em "Celul" e "ar". */}
                <span className="whitespace-nowrap">
                  {contact.phone_number ? telefoneParaLer(contact.phone_number) : "—"}
                </span>
                {contact.phone_number && textoDoTipoDoTelefone(contact.phone_type, t) && (
                  <span className="ml-2 inline-block text-xs whitespace-nowrap text-muted-foreground">
                    {textoDoTipoDoTelefone(contact.phone_type, t)}
                  </span>
                )}
              </dd>
            </div>
          )}
          {linksDoContato.length > 0 && (
            <div className={LINHA}>
              <dt className={ROTULO}>{t("Links")}</dt>
              <dd className={VALOR}>
                <ListaDeLinks links={linksDoContato} />
              </dd>
            </div>
          )}
          {/*
            A data gravada pelo "Editar contato" (e pela proposta aprovada),
            enxergada aqui — é ela que o cron `contact-birthdays` lê para
            emitir `contact.birthday`. A string vira `dd/MM/yyyy` PELOS
            PEDAÇOS: `new Date("1990-09-14")` nasce à meia-noite em UTC, e
            `format` no fuso da tela (UTC-3) devolveria 13/09 — o
            aniversário de ontem para quem olha.
          */}
          <div className={LINHA}>
            <dt className={ROTULO}>{t("Data de nascimento")}</dt>
            <dd className={VALOR}>
              {contact.birthdate ? contact.birthdate.split("-").reverse().join("/") : "—"}
            </dd>
          </div>
          {(contact.zip_code || contact.street || contact.city || contact.state) && (
            <div className={LINHA}>
              <dt className={ROTULO}>{t("Endereço")}</dt>
              <dd className={VALOR}>
                {[
                  contact.street,
                  contact.number,
                  contact.complement,
                  contact.district,
                  contact.city,
                  contact.state,
                  contact.zip_code,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </dd>
            </div>
          )}
          {/*
            A origem sai do `source_metadata` quando ele tem algo melhor a
            dizer, e cai na coluna `source` quando não tem. Antes esta linha
            lia só a coluna, e a resposta era `site` para quem chegou pelo
            link do site, ou o nome da plataforma para quem clicou num
            anúncio — mesmo com o `utm_source` da campanha gravado ao lado.
          */}
          <div className={LINHA}>
            <dt className={ROTULO}>{t("Origem")}</dt>
            <dd className={VALOR}>{nomeDaOrigem(origem.origem, t)}</dd>
          </div>
          <NivelDaOrigem rotulo={t("Campanha")} valor={origem.campanha} />
          <NivelDaOrigem rotulo={t("Conjunto")} valor={origem.conjunto} />
          <NivelDaOrigem rotulo={t("Anúncio")} valor={origem.anuncio} />
          <NivelDaOrigem rotulo={t("Posicionamento")} valor={origem.posicionamento} />
          {origem.semPosicionamentoDeAnuncio && (
            <div className={LINHA}>
              <dt className={ROTULO}>{t("Posicionamento")}</dt>
              <dd className="min-w-0 text-sm text-muted-foreground">
                {t("A plataforma não informa o posicionamento de cada clique em anúncio.")}
              </dd>
            </div>
          )}
          <div className={LINHA}>
            <dt className={ROTULO}>{t("Última atividade")}</dt>
            <dd className={VALOR}>
              {contact.last_activity_at
                ? format(new Date(contact.last_activity_at), "dd/MM/yyyy HH:mm", {
                    locale: localeDaData,
                  })
                : "—"}
            </dd>
          </div>
          <div className={LINHA}>
            <dt className={ROTULO}>{t("Criado em")}</dt>
            <dd className={VALOR}>
              {format(new Date(contact.created_at), "dd/MM/yyyy", { locale: localeDaData })}
            </dd>
          </div>
          {/*
            Escondido quando nulo, em vez de mostrar "—": aqui a ausência não
            é dado faltando, é "ainda não é cliente". Um travessão nesta
            linha leria como falha de cadastro. E escondido com a regra
            "Clientes pela agenda" desligada: a data está congelada.
          */}
          {clientesLigado && contact.first_service_at && (
            <div className={LINHA}>
              <dt className={ROTULO}>{t("Cliente desde")}</dt>
              <dd className={VALOR}>
                {format(new Date(contact.first_service_at), "dd/MM/yyyy", {
                  locale: localeDaData,
                })}
              </dd>
            </div>
          )}
          <div className={LINHA}>
            <dt className={ROTULO}>Tags</dt>
            <dd className="flex min-w-0 flex-wrap gap-1 text-[15px] lg:text-sm">
              {contact.tags.length === 0
                ? "—"
                : contact.tags.map((t) => <ChipDeEtiqueta key={t} tag={t} />)}
            </dd>
          </div>
        </dl>
      </Card>
      {/* CARTEIRA DO CLIENTE (#2591): de quem é este cliente. Fica na Visão
          geral, junto dos dados que dizem "quem é esta pessoa" — quem atende
          responde a pergunta antes de prometer o negócio, e o gerente muda o
          dono aqui (o seletor só aparece para `manager`+; o gate real é o da
          rota `PATCH /contacts/[id]/carteira`). Só de `agent` para cima: é
          o piso do GET da carteira, e o `viewer` receberia 403. */}
      {activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent && (
        <CartaoDaCarteira contactId={contactId} papelDoUsuario={activeOrg.role} />
      )}
      <RoteirosDoContato contactId={contactId} />
      {/* AS ÚLTIMAS COMPRAS (issue #3179): a MESMA seção do painel do Inbox,
          na ficha do contato — negócios ganhos em todos os funis, com data,
          título, valor, campos escolhidos pela organização e atalho. */}
      {!contact.is_anonymized && (
        // `empty:hidden`: a seção não desenha nada enquanto carrega nem quando
        // o contato não tem compra, e o cartão vazio leria como tela quebrada.
        <div className="rounded-xl bg-surface p-4 shadow-sm empty:hidden sm:p-5">
          <UltimasComprasDoContato contactId={contactId} />
        </div>
      )}
      {/*
        O que os módulos de dados instalados guardam sobre esta pessoa. A lista vem do servidor e
        é vazia quando não há módulo com ficha de contato — então quem não instalou nada não vê
        nada a mais, que é o estado de primeira classe do não-negociável 1.
      */}
      {paineisDeModulo.map((painel) => (
        <FichasDoModulo
          key={`${painel.modulo}:${painel.objeto}`}
          modulo={painel.modulo}
          objeto={painel.objeto}
          contatoId={contactId}
        />
      ))}
    </>
  );

  const cartaoLgpd = (
    <Card className="space-y-3 p-4 sm:p-5">
      <div>
        <h3 className="ds-titulo-de-cartao text-foreground">
          {t("Direito ao esquecimento (LGPD)")}
        </h3>
        <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
          {t(
            "A anonimização é irreversível. Use somente após confirmação formal do titular ou ordem judicial.",
          )}
        </p>
      </div>
      {contact.is_anonymized ? (
        <p className="text-sm text-muted-foreground">
          {t("Este contato já foi anonimizado")}
          {contact.anonymized_at &&
            ` em ${format(new Date(contact.anonymized_at), "dd/MM/yyyy HH:mm", { locale: localeDaData })}`}
          .
        </p>
      ) : (
        <Button variant="destructive" onClick={() => setAnonOpen(true)}>
          {t("Anonimizar contato")}
        </Button>
      )}
    </Card>
  );

  return (
    <div className="space-y-4">
      <NoCabecalho>
        <Button
          onClick={() => setNovoOpen(true)}
          aria-label={t("Adicionar contato")}
          className="max-md:w-11 max-md:px-0"
        >
          <Plus size={16} weight="bold" aria-hidden />
          <span className="max-md:hidden">{t("Adicionar contato")}</span>
        </Button>
      </NoCabecalho>
      {/* Montado só quando aberto: a ficha não paga as consultas do formulário. */}
      {novoOpen ? <NewContactDialog open onOpenChange={setNovoOpen} /> : null}
      <VoltarParaContatos rotulo={t("Contatos")} />

      {contact.is_anonymized && (
        <div
          role="alert"
          className="sticky top-0 z-20 flex items-center gap-3 rounded-xl bg-error-bg p-3 text-sm text-error-fg"
        >
          <ShieldCheck size={18} weight="duotone" aria-hidden />
          <span>
            {t("Contato anonimizado (LGPD)")}
            {contact.anonymized_at &&
              ` em ${format(new Date(contact.anonymized_at), "dd/MM/yyyy", { locale: localeDaData })}`}
            {t(" — edição bloqueada.")}
          </span>
        </div>
      )}

      {/* O topo do contato (base E): avatar com o selo do canal, nome, contatos e
          selos; as ações em botões redondos com o rótulo embaixo. No computador
          fica num cartão, com as ações à direita e "Editar" em pílula depois da
          divisória. No celular (desenho aprovado) vai direto sobre o fundo, tudo
          centralizado, e "Editar" é mais um botão redondo da fileira. Sem
          `bg-surface` (só `md:bg-surface`): é essa classe que acinzenta o botão
          secundário dentro de cartão, e o desenho tem "Editar" branco com sombra. */}
      <section
        className="md:rounded-xl md:bg-surface md:px-5 md:py-4 md:shadow-sm"
        data-topo-da-ficha=""
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
          <div className="flex min-w-0 flex-1 flex-col items-center gap-3 text-center md:flex-row md:items-center md:gap-5 md:text-left">
            {/* A foto do contato não chega por esta rota: o avatar mostra as iniciais. */}
            <AvatarDoContato
              nome={displayName}
              canal={conversaRecente?.channel ?? null}
              className="size-16 md:size-24 [&>span:first-child]:text-xl [&>span:nth-child(2)]:size-7 [&>span:nth-child(2)>svg]:size-4"
            />
            <div className="min-w-0">
              {/* Sem truncar: nome é dado que a tela existe pra mostrar, e cortar
                  com reticências sem um jeito de ver o resto violaria o princípio
                  de nunca esconder informação crítica. Deixa quebrar linha.
                  `h2`: o `h1` da página é o título da área, na casca. */}
              {/* 22px no celular, com o avatar de 64px: em 24px/80px o topo da
                  ficha ocupava 62% da primeira tela (revisão de 19/11/2026). No
                  computador, o título de tela. */}
              <h2
                className="text-[22px] leading-[1.1] font-bold tracking-[-0.022em] break-words text-foreground md:text-[length:var(--tipo-titulo-de-tela)]"
                data-nome-do-contato=""
              >
                {displayName}
              </h2>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[15px] text-muted-foreground md:justify-start lg:text-sm">
                {contact.phone_number && (
                  <span className="tabular-nums">{telefoneParaLer(contact.phone_number)}</span>
                )}
                {contact.email && contact.phone_number && <span aria-hidden>·</span>}
                {contact.email && <span className="min-w-0 break-all">{contact.email}</span>}
              </div>
              <div className="mt-2.5 flex flex-wrap justify-center gap-1.5 md:justify-start">
                {contact.tags.map((t) => (
                  <ChipDeEtiqueta key={t} tag={t} />
                ))}
                {/* De onde a pessoa chegou: a coluna `source`. A origem inteira
                    (campanha, conjunto, anúncio) está em "Dados" e em "Origem". */}
                <SeloDaOrigem origem={contact.source} comRotulo />
                {contact.is_blocked && <Badge variant="warning">{t("Bloqueado")}</Badge>}
                {/* Selo lido da COLUNA, nunca da etiqueta (critério 5): editar
                    etiquetas não apaga o selo — mesma regra do "Bloqueado" acima. */}
                {contact.is_personal && <Badge variant="secondary">{t("Pessoal")}</Badge>}
                {/* O TIPO DO CONTATO (issue 3005, fatia 1): selo lido da COLUNA
                    (`contacts.contact_type`), mesma regra dos de cima — a etiqueta
                    `fornecedor` é de trabalho e removível; o selo não. Só o
                    fornecedor aparece: cliente é o padrão da coluna. */}
                {contact.contact_type === "fornecedor" && (
                  <Badge variant="secondary">{t("Fornecedor")}</Badge>
                )}
                {/* A marca PERMANENTE (issue 2379): lida da COLUNA, mesma régua do
                    "Bloqueado" e do "Pessoal" — a devolução não a apaga, então o selo
                    continua a verdade mesmo quando a conversa já voltou ao automático. */}
                {contact.ai_opt_out && (
                  <Badge variant="secondary">{t("Sempre atendimento humano")}</Badge>
                )}
                {contact.is_anonymized && <Badge variant="destructive">{t("Anonimizado")}</Badge>}
              </div>
            </div>
          </div>
          {podeAgir && (
            <div className="flex shrink-0 flex-wrap items-start justify-center gap-x-3 gap-y-3 md:gap-x-4 lg:flex-nowrap lg:items-center lg:justify-end">
              {/* Só a org que pareou chamada de voz vê este botão. */}
              <DialButton contactId={contactId} hasPhone={!!contact.phone_number} redondo />
              {acaoDaConversa}
              <AcaoRedonda
                icone={<PencilSimple weight="regular" className="text-foreground" />}
                rotulo={t("Editar")}
                pilulaNoComputador
                className="md:order-2"
                onClick={() => setEditOpen(true)}
              />
              {temMaisAcoes && (
                <AcaoRedonda
                  icone={<DotsThree weight="bold" className="text-foreground" />}
                  rotulo={maisAcoesAbertas ? t("Menos") : t("Mais")}
                  aria-label={maisAcoesAbertas ? t("Menos ações") : t("Mais ações")}
                  aria-expanded={maisAcoesAbertas}
                  data-mais-acoes=""
                  title={
                    maisAcoesAbertas
                      ? t("Deixa à vista só a ação principal.")
                      : t("Mostra as outras ações deste contato.")
                  }
                  onClick={() => setMaisAcoesAbertas((v) => !v)}
                />
              )}
              <span
                aria-hidden
                className="hidden h-12 w-px self-center bg-border md:order-1 md:block"
              />
            </div>
          )}
        </div>
        {podeAgir && temMaisAcoes && maisAcoesAbertas && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 lg:justify-end">
            {/* O CAMINHO DE VOLTA do descadastro. Sem ele, o contato que pediu
                para sair — ou que caiu num falso positivo — ficava preso para
                sempre: `before-send` recusa todo envio, o funil não cria lead,
                o follow-up não retoma. A regra W-02 previu o override
                ("Tenant admin pode desbloquear manualmente; ação auditada") e o
                produto não tinha porta nenhuma para exercê-lo.

                Só ADMIN, como a regra nomeia: desfazer um pedido de descadastro
                não é editar cadastro, é reabrir um canal que o cliente fechou —
                e quem clica responde pela decisão. */}
            {/* Confirmação antes do clique: nenhum caminho do produto bloqueia
                de novo à mão (o único escritor de is_blocked=true é o STOP do
                próprio cliente, em lib/channels/pos-entrada.ts), então um clique
                errado ao lado do "Editar" reabriria um canal que só o cliente
                consegue fechar outra vez. */}
            {contact.is_blocked && isAdmin && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" disabled={desbloquear.isPending} className="shrink-0">
                    <LockOpen size={16} weight="bold" aria-hidden />
                    <span>{t("Desbloquear")}</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Desbloquear este contato?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t(
                        "Este contato pediu para não receber mais mensagens. Desbloquear volta a permitir campanhas, follow-ups e respostas da IA para ele, e a ação fica registrada na auditoria em seu nome.",
                      )}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => desbloquear.mutate()}>
                      {t("Desbloquear")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {/* PESSOAL (spec 21, etapa 15): gerente marca e desmarca; sem
                exceção de envio — quem é pessoal não recebe por nenhum caminho.
                Marcar confirma (esconde da operação); desmarcar é direto. */}
            {!contact.is_personal && podeMarcarPessoal && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    disabled={marcarPessoal.isPending}
                    className="shrink-0"
                    data-testid="marcar-pessoal"
                  >
                    <span>{t("Marcar como pessoal")}</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Marcar este contato como pessoal?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t(
                        "O contato sai da operação: conversas fecham, IA, follow-ups, campanha e envios param. O histórico continua no banco e volta à vista ao desmarcar; follow-ups e campanhas cancelados não voltam.",
                      )}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => marcarPessoal.mutate()}>
                      {t("Marcar como pessoal")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {contact.is_personal && podeMarcarPessoal && (
              <Button
                variant="outline"
                disabled={desmarcarPessoal.isPending}
                className="shrink-0"
                data-testid="desmarcar-pessoal"
                onClick={() => desmarcarPessoal.mutate()}
              >
                <span>
                  {desmarcarPessoal.isPending ? t("Desmarcando...") : t("Desmarcar pessoal")}
                </span>
              </Button>
            )}
            {/* SEMPRE ATENDIMENTO HUMANO (issue 2379): a marca que a devolução
                NÃO desfaz — nem a manual, nem a automática do cron. Marcar
                confirma (a IA para de vez); remover é direto e NÃO devolve o
                atendimento, que continua sendo gesto do botão "Devolver ao
                automático". Mesmo gate de pessoal: decisão operacional. */}
            {!contact.ai_opt_out && podeMarcarPessoal && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    disabled={marcarSempreHumano.isPending}
                    className="shrink-0"
                    data-testid="marcar-sempre-humano"
                  >
                    <span>{t("Marcar como sempre humano")}</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {t("Marcar este contato como sempre humano?")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {t(
                        "A IA deixa de responder este contato para sempre: a devolução automática e o botão de devolver ao automático passam a recusar, e a marca só sai por aqui. A conversa atual continua com a equipe.",
                      )}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => marcarSempreHumano.mutate()}>
                      {t("Marcar como sempre humano")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {contact.ai_opt_out && podeMarcarPessoal && (
              <Button
                variant="outline"
                disabled={desmarcarSempreHumano.isPending}
                className="shrink-0"
                data-testid="desmarcar-sempre-humano"
                onClick={() => desmarcarSempreHumano.mutate()}
              >
                <span>
                  {desmarcarSempreHumano.isPending
                    ? t("Removendo...")
                    : t("Remover marca de humano")}
                </span>
              </Button>
            )}
            {podeJuntar && (
              <Button
                variant="outline"
                onClick={() => setJuntarOpen(true)}
                className="shrink-0"
                data-testid="juntar-com-outra-ficha"
              >
                <span>{t("Juntar com outra ficha")}</span>
              </Button>
            )}
          </div>
        )}
      </section>

      {/* ANTES do corpo da ficha: é o único conteúdo desta tela que PEDE uma
          ação. Enterrado lá dentro, viraria pendência que só
          quem já sabe que existe encontra — e a fila deixaria de ser fila.
          Some sozinho quando não há nada aguardando. */}
      {!contact.is_anonymized && user.support?.access_mode !== "support_readonly" && (
        <PropostasDeDado
          contactId={contactId}
          podeDecidir={Boolean(activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent)}
          aoDecidir={() => void q.refetch()}
        />
      )}

      <CorpoDaFicha
        contactId={contactId}
        naBaseDesde={contact.created_at}
        acaoSemConversa={acaoSemConversa}
        lateral={
          <>
            {visaoGeral}
            {isAdmin && cartaoLgpd}
          </>
        }
      />

      <EditContactDialog
        contact={contact}
        open={editOpen}
        onOpenChange={setEditOpen}
        customFieldDefs={camposPorEscopo(
          camposDoFunil(pipelineQuery.data?.pipeline.settings ?? null),
          "contato",
        )}
        vocabulario={vocabularioDeEtiquetas.data}
        canonicalTags={canonicalTags}
      />
      <AnonymizeDialog contactId={contactId} open={anonOpen} onOpenChange={setAnonOpen} />
      {seletorDeCanal}
      {podeJuntar && (
        <JuntarComOutraFicha
          contatoAtual={contact}
          open={juntarOpen}
          onOpenChange={setJuntarOpen}
        />
      )}
    </div>
  );
}
