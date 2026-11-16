/**
 * A LISTA DE CANAIS DA TELA DE CONEXÕES (base E, Etapa 3).
 *
 * A coluna da esquerda agrupa os canais por TIPO, e o endereço da tela guarda o
 * que está aberto (`?aba=`, `?sub=`, `?canal=`). As duas regras moram aqui, sem
 * React, para poderem ser testadas e para a moldura servir a duas rotas: a de
 * Conexões e a da loja, que desenha a mesma coluna.
 *
 * A tela não escreve nome de provedor (doutrina de restrição de canal): quem
 * classifica é `fonteDeTemplates` e as constantes de `lib/channels/capabilities`.
 */
import type { ChannelSession } from "@/hooks/channels/useChannelSessions";
import {
  CHANNEL_PROVIDER_EMAIL,
  CHANNEL_PROVIDER_INSTAGRAM,
  CHANNEL_PROVIDER_SITE,
  CHANNEL_PROVIDER_SOCIAL,
} from "@/lib/channels/capabilities";
import { canalDesativado } from "@/lib/channels/desativado";
import { lerEstadoDoCanal } from "@/lib/channels/estado";
import { fonteDeTemplates } from "@/lib/channels/templates-fonte";

/** As abas que `?aba=` aceita desde antes da moldura. O endereço não mudou. */
export const ABAS_DE_CONEXOES = ["numeros", "oficial", "parceiro", "telefonia", "sociais", "voz", "graph"] as const;
export type AbaDeConexoes = (typeof ABAS_DE_CONEXOES)[number];
export type SubDeConexoes = "conexao" | "templates";

/** As abas em que um número de WhatsApp tem detalhe próprio (e ações de número). */
export type AbaDeNumero = "numeros" | "oficial" | "parceiro" | "graph";

export type TipoDeCanal = "qr" | "oficial" | "parceiro" | "graph" | "social" | "instagram" | "email" | "site";

export function tipoDoCanal(c: Pick<ChannelSession, "provider">): TipoDeCanal {
  if (c.provider === CHANNEL_PROVIDER_SOCIAL) return "social";
  if (c.provider === CHANNEL_PROVIDER_INSTAGRAM) return "instagram";
  if (c.provider === CHANNEL_PROVIDER_EMAIL) return "email";
  if (c.provider === CHANNEL_PROVIDER_SITE) return "site";
  const fonte = fonteDeTemplates(c.provider);
  if (fonte === "oficial") return "oficial";
  if (fonte === "parceiro") return "parceiro";
  if (fonte === "graph") return "graph";
  return "qr";
}

const ABA_DO_TIPO: Record<"qr" | "oficial" | "parceiro" | "graph", AbaDeNumero> = {
  qr: "numeros",
  oficial: "oficial",
  parceiro: "parceiro",
  graph: "graph",
};

/**
 * Os canais que são NÚMERO de WhatsApp: os que a tela de números desenha e os
 * que "Pausar todas" comanda. Rede social, chat do site, e-mail e Instagram têm
 * tela própria e ficam de fora, como já ficavam.
 */
export function canaisDeNumero(sessoes: readonly ChannelSession[] | undefined): ChannelSession[] {
  return (sessoes ?? []).filter((s) => {
    const tipo = tipoDoCanal(s);
    return tipo === "qr" || tipo === "oficial" || tipo === "parceiro" || tipo === "graph";
  });
}

/** Os números de uma aba, na ordem em que a listagem os devolve. */
export function numerosDaAba(sessoes: readonly ChannelSession[] | undefined, aba: AbaDeNumero): ChannelSession[] {
  return canaisDeNumero(sessoes).filter((s) => ABA_DO_TIPO[tipoDoCanal(s) as keyof typeof ABA_DO_TIPO] === aba);
}

export function ehAbaDeNumero(aba: AbaDeConexoes): aba is AbaDeNumero {
  return aba === "numeros" || aba === "oficial" || aba === "parceiro" || aba === "graph";
}

// ─── O endereço ──────────────────────────────────────────────────────────────

export interface LugarEmConexoes {
  aba: AbaDeConexoes;
  sub: SubDeConexoes;
  /** O número escolhido na coluna da esquerda. Sem ele, vale o primeiro da aba. */
  canal: string | null;
  /**
   * O endereço pede um detalhe (`?aba=` ou `?canal=`)? No celular a lista ocupa
   * a tela, e é isto que decide se quem aparece é a lista ou o detalhe.
   */
  pedeDetalhe: boolean;
}

type Parametros = { get(nome: string): string | null };

export function lerLugar(params: Parametros, graphLigado: boolean): LugarEmConexoes {
  const cru = params.get("aba");
  const conhecida = (ABAS_DE_CONEXOES as readonly string[]).includes(cru ?? "") ? (cru as AbaDeConexoes) : null;
  // A aba do canal extra só existe na instalação que o liga: sem ele, nem o
  // endereço escrito à mão a abre.
  const aba: AbaDeConexoes = conhecida === "graph" && !graphLigado ? "numeros" : (conhecida ?? "numeros");
  const sub: SubDeConexoes = params.get("sub") === "templates" ? "templates" : "conexao";
  const canal = params.get("canal");
  return { aba, sub, canal: canal || null, pedeDetalhe: conhecida !== null || !!canal };
}

/**
 * O endereço de um lugar da tela. `aba=numeros` sai do endereço quando não há
 * mais nada a dizer, como sempre saiu; com `detalhe` ela fica, porque no celular
 * é o que diz "abra o detalhe" mesmo sem número escolhido.
 */
export function enderecoDeConexoes(lugar: {
  aba: AbaDeConexoes;
  sub?: SubDeConexoes;
  canal?: string | null;
  detalhe?: boolean;
}): string {
  const q = new URLSearchParams();
  if (lugar.aba !== "numeros" || (lugar.detalhe && !lugar.canal)) q.set("aba", lugar.aba);
  if (lugar.sub && lugar.sub !== "conexao") q.set("sub", lugar.sub);
  if (lugar.canal) q.set("canal", lugar.canal);
  const qs = q.toString();
  return qs ? `/app/connections?${qs}` : "/app/connections";
}

// ─── As linhas ───────────────────────────────────────────────────────────────

/** Verde conectado, âmbar atenção ou pausado, vermelho caído, cinza não conectado. */
export type EstadoDaLinha = "conectado" | "atencao" | "pausado" | "caiu" | "desligado";

/** O selo de cada estado, em português: quem desenha passa por `t()`. */
export const ROTULO_DO_ESTADO: Record<EstadoDaLinha, string> = {
  conectado: "Conectado",
  atencao: "Precisa de atenção",
  pausado: "Pausado",
  caiu: "Caiu",
  desligado: "Não conectado",
};

export function estadoDoCanal(c: Pick<ChannelSession, "status" | "metadata">): EstadoDaLinha {
  // A pausa é vontade de quem opera e vence a saúde: um número pausado e no ar
  // não está atendendo, e é isso que a linha precisa dizer.
  if (canalDesativado(c.metadata)) return "pausado";
  const tom = lerEstadoDoCanal(c.status).tom;
  if (tom === "success") return "conectado";
  if (tom === "error") return "caiu";
  return "atencao";
}

export type IconeDaLinha = "whatsapp" | "instagram" | "redes" | "loja" | "email" | "site" | "telefone" | "voz";

export interface LinhaDeCanal {
  /** Único na lista. É por ele que a moldura marca a linha aberta. */
  chave: string;
  icone: IconeDaLinha;
  /** O canal real por trás da linha, quando há um. O nome dele vem de `channelLabel`. */
  canal: ChannelSession | null;
  /** O nome do TIPO, para a linha sem canal. Em português: quem desenha traduz. */
  rotulo: string;
  /** `false` quando o rótulo veio pronto do servidor (marca do parceiro). */
  traduzir: boolean;
  /** `null` = não deu para saber: a linha aparece sem afirmar estado. */
  estado: EstadoDaLinha | null;
  href: string;
}

export interface GrupoDeCanais {
  id: "qr" | "oficial" | "sociais" | "ecommerce" | "outros";
  titulo: string;
  linhas: LinhaDeCanal[];
}

export interface EntradaDaLista {
  sessoes: readonly ChannelSession[] | undefined;
  /** O canal extra da instalação. `null` = desligado, e a linha nem existe. */
  graphParceiro: { label: string } | null;
  /** A loja. `null` = a integração não está configurada nesta instalação. */
  loja: { estado: EstadoDaLinha } | null;
  /** `null` = a leitura ainda não chegou ou falhou. */
  telefone: EstadoDaLinha | null;
  voz: EstadoDaLinha | null;
}

export const ENDERECO_DA_LOJA = "/app/integrations/nuvemshop";

/** A chave da linha que representa um lugar da tela de Conexões. */
export function chaveDoLugar(aba: AbaDeConexoes, canal: string | null): string {
  return canal ? `${aba}:${canal}` : aba;
}

function linhasDe(
  sessoes: readonly ChannelSession[],
  tipo: TipoDeCanal,
  semCanal: Omit<LinhaDeCanal, "canal" | "estado">,
  href: (c: ChannelSession) => string,
  chave: (c: ChannelSession) => string,
): LinhaDeCanal[] {
  const doTipo = sessoes.filter((s) => tipoDoCanal(s) === tipo);
  // Tipo sem canal criado continua na lista, em cinza: é a porta para conectar.
  if (doTipo.length === 0) return [{ ...semCanal, canal: null, estado: "desligado" }];
  return doTipo.map((c) => ({ ...semCanal, chave: chave(c), canal: c, estado: estadoDoCanal(c), href: href(c) }));
}

export function montarGrupos(e: EntradaDaLista): GrupoDeCanais[] {
  const sessoes = e.sessoes ?? [];
  const numero = (aba: AbaDeNumero, tipo: "qr" | "oficial" | "parceiro" | "graph", rotulo: string, traduzir = true) =>
    linhasDe(
      sessoes,
      tipo,
      { chave: aba, icone: "whatsapp", rotulo, traduzir, href: enderecoDeConexoes({ aba, detalhe: true }) },
      (c) => enderecoDeConexoes({ aba, canal: c.id }),
      (c) => chaveDoLugar(aba, c.id),
    );
  const fora = (tipo: TipoDeCanal, icone: IconeDaLinha, rotulo: string, href: string) =>
    linhasDe(sessoes, tipo, { chave: href, icone, rotulo, traduzir: true, href }, () => href, (c) => `${href}:${c.id}`);

  const grupos: GrupoDeCanais[] = [
    { id: "qr", titulo: "WhatsApp por QR", linhas: numero("numeros", "qr", "WhatsApp por QR") },
    {
      id: "oficial",
      titulo: "WhatsApp oficial",
      linhas: [
        ...numero("oficial", "oficial", "API Oficial (Meta)"),
        ...numero("parceiro", "parceiro", "Provedor parceiro"),
        ...(e.graphParceiro ? numero("graph", "graph", e.graphParceiro.label, false) : []),
      ],
    },
    {
      id: "sociais",
      titulo: "Redes sociais",
      linhas: [
        // As contas ligadas pelo intermediário abrem todas a mesma tela: a
        // linha aberta é a do tipo, e não a de uma conta.
        ...linhasDe(
          sessoes,
          "social",
          { chave: "sociais", icone: "redes", rotulo: "Redes sociais", traduzir: true, href: enderecoDeConexoes({ aba: "sociais" }) },
          () => enderecoDeConexoes({ aba: "sociais" }),
          (c) => `sociais:${c.id}`,
        ),
        ...fora("instagram", "instagram", "Instagram", "/app/settings/instagram"),
      ],
    },
  ];
  if (e.loja) {
    grupos.push({
      id: "ecommerce",
      titulo: "E-commerce",
      linhas: [
        { chave: "loja", icone: "loja", canal: null, rotulo: "Nuvemshop", traduzir: false, estado: e.loja.estado, href: ENDERECO_DA_LOJA },
      ],
    });
  }
  grupos.push({
    id: "outros",
    titulo: "Outros canais",
    linhas: [
      ...fora("email", "email", "E-mail", "/app/settings/email"),
      ...fora("site", "site", "Chat do site", "/app/settings/chat-do-site"),
      { chave: "telefonia", icone: "telefone", canal: null, rotulo: "Telefone", traduzir: true, estado: e.telefone, href: enderecoDeConexoes({ aba: "telefonia" }) },
      { chave: "voz", icone: "voz", canal: null, rotulo: "Chamada de voz", traduzir: true, estado: e.voz, href: enderecoDeConexoes({ aba: "voz" }) },
    ],
  });
  return grupos;
}

/**
 * A linha que fica marcada para um lugar da tela. Nas abas de número, sem
 * `?canal=` no endereço, é o primeiro número da aba; sem número nenhum, é a
 * linha cinza do tipo.
 */
export function linhaAberta(
  lugar: Pick<LugarEmConexoes, "aba" | "canal">,
  sessoes: readonly ChannelSession[] | undefined,
): string {
  if (!ehAbaDeNumero(lugar.aba)) return lugar.aba;
  const escolhido = numeroEscolhido(lugar, sessoes);
  return chaveDoLugar(lugar.aba, escolhido?.id ?? null);
}

/** O número que o detalhe mostra: o do endereço, ou o primeiro da aba. */
export function numeroEscolhido(
  lugar: Pick<LugarEmConexoes, "aba" | "canal">,
  sessoes: readonly ChannelSession[] | undefined,
): ChannelSession | null {
  if (!ehAbaDeNumero(lugar.aba)) return null;
  const daAba = numerosDaAba(sessoes, lugar.aba);
  return daAba.find((c) => c.id === lugar.canal) ?? daAba[0] ?? null;
}
