/**
 * Ler de qual anúncio o contato veio — o outro lado da 0164.
 *
 * A 0164 (`lib/leads/atribuicao-de-anuncio.ts`) ESTAMPA a atribuição no contato,
 * com guarda de primeiro toque e merge atômico no banco. Este arquivo é o
 * primeiro consumidor dela: até aqui o dado era só de escrita.
 *
 * Não reaproveito o tipo `AtribuicaoDeAnuncio` daquele módulo de propósito. Ele
 * é o formato de ESCRITA e carrega `bruto` — o payload inteiro de onde o dado
 * saiu, que existe para ser prova e pode ter qualquer tamanho. Quem vai enviar
 * precisa de três campos, e arrastar o payload cru para dentro do caminho de
 * envio só criaria chance de ele vazar para um log ou para o fio.
 */
import {
  lerIdentificadoresGoogle,
  type IdentificadoresGoogle,
} from "@/lib/plataformas-de-anuncio/google/identificadores";
import type { SupabaseClient } from "@supabase/supabase-js";

import { recusouRastreio } from "@/lib/leads/consentimento-de-rastreio";
import { plataformaDe } from "@/lib/leads/toques";
import { ehPlataformaConhecida } from "@/lib/plataformas-de-anuncio/registry";
import type { PlataformaDeAnuncio } from "@/lib/plataformas-de-anuncio/types";

export interface AtribuicaoParaEnvio {
  plataforma: PlataformaDeAnuncio;
  /** `ad_source_id` — o clique que abriu a conversa: `ctwa_clid` ou o `fbclid`/`gclid` do formulário. */
  cliqueDeOrigem: string;
  telefone: string | null;
  /**
   * Presente quando o clique foi capturado na PÁGINA (formulário): a identidade
   * que a plataforma casa é o `fbc`/`fbp` do navegador, e não o `ctwa_clid` da
   * conversa. Vem de `source_metadata` — `ad_click_source: "site"` marca a
   * captura, e as duas chaves são o que o formulário mandou.
   */
  identidadeDoNavegador?: { fbc: string | null; fbp: string | null };
  identificadoresGoogle?: IdentificadoresGoogle;
  /**
   * O que mais a ficha sabe da pessoa, EM CLARO (Nautilus 5.5): o hash e a
   * normalização são do transporte, como o telefone. IP e navegador só quando
   * o formulário postou direto do navegador dela (`origin` presente): quando o
   * Elementor ou o RD postam, o IP é o do servidor deles e não identifica
   * ninguém.
   */
  cliente?: DadosDoCliente;
  /** P6: `aceito` quando o site disse que a pessoa aceitou; `null` sem sinal. */
  consentimento?: "aceito" | null;
  /** O cookie do pixel do TikTok (`_ttp`), quando o formulário o mandou (5.7). */
  ttp?: string | null;
}

export interface DadosDoCliente {
  /** O id do contato no CRM, para o `external_id` (sempre presente). */
  idExterno: string;
  email: string | null;
  nome: string | null;
  cidade: string | null;
  estado: string | null;
  cep: string | null;
  ip: string | null;
  navegador: string | null;
}

export type LeituraDeAtribuicao =
  | { temAtribuicao: true; atribuicao: AtribuicaoParaEnvio }
  | {
      temAtribuicao: false;
      motivo: "sem_contato" | "sem_atribuicao" | "plataforma_desconhecida" | "sem_consentimento";
    };

/**
 * ⚠️ FILTRA `organization_id` MESMO TENDO O ID DO CONTATO. O chamador é um
 * worker com client service-role, que bypassa RLS: um `contact_id` de outra
 * organização (por dado corrompido ou por bug de quem monta o evento) leria o
 * telefone e o clique de um terceiro e reportaria a venda na conta de anúncios
 * errada. O mesmo padrão de `encerraDemanda`, e pelo mesmo motivo.
 */
export async function lerAtribuicao(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string | null,
  /** O negócio que está sendo reportado: é por ele que se acha a captação do site. */
  leadId?: string | null,
): Promise<LeituraDeAtribuicao> {
  if (!contactId) return { temAtribuicao: false, motivo: "sem_contato" };

  const { data, error } = await admin
    .from("contacts")
    .select("phone_number, source_metadata, email, name, display_name, city, state, zip_code")
    .eq("id", contactId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) throw new Error("Não foi possível ler a origem do contato.");
  if (!data) return { temAtribuicao: false, motivo: "sem_contato" };

  const linha = data as {
    phone_number: string | null;
    source_metadata: unknown;
    email?: string | null;
    name?: string | null;
    display_name?: string | null;
    city?: string | null;
    state?: string | null;
    zip_code?: string | null;
  };
  const meta =
    linha.source_metadata && typeof linha.source_metadata === "object"
      ? (linha.source_metadata as Record<string, unknown>)
      : {};

  // P6: quem recusou marketing no site não vai para plataforma nenhuma.
  if (recusouRastreio(meta)) return { temAtribuicao: false, motivo: "sem_consentimento" };

  const clique = typeof meta.ad_source_id === "string" ? meta.ad_source_id.trim() : "";
  const telefone = linha.phone_number ? linha.phone_number.replace(/\D/g, "") || null : null;

  const fbc = typeof meta.fbc === "string" && meta.fbc.trim() !== "" ? meta.fbc.trim() : null;
  const fbp = typeof meta.fbp === "string" && meta.fbp.trim() !== "" ? meta.fbp.trim() : null;

  // Quem chegou pela PÁGINA é reportado SEM clique — o `ctwa_clid` é o formato
  // do anúncio clique-pro-WhatsApp e não descreve este lead. Dois casos, um
  // caminho só:
  //
  //  - a origem de site que a `main` já trata (link com UTM da Meta, sem
  //    clique): a pessoa veio de um anúncio que levou à página, e a venda é
  //    reportada pelo telefone;
  //  - o FORMULÁRIO (#2317), marcado com `ad_click_source: "site"` na captura:
  //    o clique veio da landing page, não de uma conversa, e a identidade é o
  //    `fbc`/`fbp` do navegador, que segue junto para o transporte.
  //
  // O `cliqueDeOrigem` vazio é o que troca a identidade no transporte — é ele
  // que faz o evento sair `system_generated` com `fbc`/`fbp` em vez de
  // `business_messaging` com `ctwa_clid`.
  const daPagina =
    meta.ad_click_source === "site" ||
    (!clique && meta.ad_platform === "site" && utmDaMeta(meta.utm_source));
  const consentimento = meta.rastreio_consentimento === "aceito" ? ("aceito" as const) : null;
  if (daPagina) {
    return {
      temAtribuicao: true,
      atribuicao: {
        plataforma: "meta_ads",
        cliqueDeOrigem: "",
        telefone,
        ...(fbc || fbp ? { identidadeDoNavegador: { fbc, fbp } } : {}),
        cliente: await dadosDoCliente(admin, organizationId, contactId, leadId ?? null, linha),
        consentimento,
      },
    };
  }

  // ─── Google e TikTok pela UTM de mídia paga, sem clique (Nautilus 5.6) ────
  //
  // O lead do anúncio do Google que chegou SEM `gclid` (formulário que perdeu
  // o parâmetro, link com UTM) ainda pode ser reportado: o Google casa pelo
  // telefone e pelo e-mail em hash (conversões otimizadas para leads), e o
  // TikTok também. Só com `utm_medium` de mídia paga: `utm_source=google`
  // sozinho pode ser tráfego orgânico marcado à mão.
  if (!clique && meta.ad_platform === "site") {
    const pela = plataformaDe(
      {},
      {
        utm_source: typeof meta.utm_source === "string" ? meta.utm_source : "",
        utm_medium: typeof meta.utm_medium === "string" ? meta.utm_medium : "",
      },
    );
    if (pela === "google_ads" || pela === "tiktok_ads") {
      return {
        temAtribuicao: true,
        atribuicao: {
          plataforma: pela,
          cliqueDeOrigem: "",
          telefone,
          cliente: await dadosDoCliente(admin, organizationId, contactId, leadId ?? null, linha),
          consentimento,
        },
      };
    }
  }

  // Sem o clique não há atribuição utilizável: é ele que liga a venda ao anúncio.
  // Ter `ad_platform` sem `ad_source_id` acontece quando o payload trouxe o
  // referral sem o identificador — a 0164 grava os dois como vieram.
  if (!clique) return { temAtribuicao: false, motivo: "sem_atribuicao" };

  // Plataforma que não está no vocabulário significa dado gravado por uma versão
  // futura (ou corrompido). Recusar explicitamente é melhor que assumir a Meta e
  // reportar a venda na conta errada.
  if (!ehPlataformaConhecida(meta.ad_platform)) {
    return { temAtribuicao: false, motivo: "plataforma_desconhecida" };
  }

  const bruto =
    meta.ad_raw && typeof meta.ad_raw === "object" ? (meta.ad_raw as Record<string, unknown>) : {};
  const ids =
    meta.ad_platform === "google_ads"
      ? lerIdentificadoresGoogle(bruto.click_identifiers ?? { gclid: clique })
      : null;
  if (meta.ad_platform === "google_ads" && !ids)
    return { temAtribuicao: false, motivo: "sem_atribuicao" };

  const ttp = meta.ad_platform === "tiktok_ads" ? texto(bruto.ttp) : null;
  return {
    temAtribuicao: true,
    atribuicao: {
      plataforma: meta.ad_platform,
      ...(ids ? { identificadoresGoogle: ids } : {}),
      ...(ttp ? { ttp } : {}),
      cliqueDeOrigem: clique,
      // Só dígitos: a plataforma exige E.164 sem `+` nem separadores ANTES do
      // hash. Normalizar depois do hash seria tarde — o hash já estaria errado.
      telefone,
      cliente: await dadosDoCliente(admin, organizationId, contactId, leadId ?? null, linha),
      consentimento,
    },
  };
}

const texto = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/**
 * Os dados da pessoa para o casamento (Nautilus 5.5). Falha na leitura da
 * captação não derruba o envio: sem IP e navegador o evento sai com o resto.
 */
async function dadosDoCliente(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  leadId: string | null,
  linha: {
    email?: string | null;
    name?: string | null;
    display_name?: string | null;
    city?: string | null;
    state?: string | null;
    zip_code?: string | null;
  },
): Promise<DadosDoCliente> {
  let ip: string | null = null;
  let navegador: string | null = null;
  if (leadId) {
    try {
      const { data } = await admin
        .from("webhook_lead_captures")
        .select("remote_ip, user_agent, origin")
        .eq("organization_id", organizationId)
        .eq("lead_id", leadId)
        .not("origin", "is", null)
        .order("received_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const c = data as { remote_ip: string | null; user_agent: string | null } | null;
      if (c) {
        ip = texto(c.remote_ip);
        navegador = texto(c.user_agent);
      }
    } catch {
      // Sem a captação, o evento sai sem IP e navegador; o resto vale.
    }
  }
  return {
    idExterno: contactId,
    email: texto(linha.email),
    nome: texto(linha.name) ?? texto(linha.display_name),
    cidade: texto(linha.city),
    estado: texto(linha.state),
    cep: texto(linha.zip_code),
    ip,
    navegador,
  };
}

/**
 * Os `utm_source` que significam "anúncio da Meta". Lista fechada e explícita:
 * quem monta o link escolhe o texto, e casar por "contém face" pegaria
 * `facebook_organico` e mandaria venda orgânica para a conta de anúncios.
 */
export const UTM_SOURCES_DA_META: ReadonlySet<string> = new Set([
  "meta",
  "facebook",
  "fb",
  "instagram",
  "ig",
]);

function utmDaMeta(valor: unknown): boolean {
  return typeof valor === "string" && UTM_SOURCES_DA_META.has(valor.trim().toLowerCase());
}
