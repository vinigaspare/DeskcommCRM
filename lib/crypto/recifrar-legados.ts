/**
 * Recifra no formato amarrado à linha o que ainda está no formato antigo.
 *
 * O formato antigo (IV de 12 bytes, sem dado associado) continua abrindo em
 * `decryptKey`, para quem atualiza não perder segredo nenhum. Enquanto ele existir
 * no banco, porém, um texto cifrado antigo ainda pode ser movido de uma linha para
 * outra. Esta passada fecha isso: lê cada linha antiga, abre, cifra de novo com o
 * contexto da própria linha e grava só se o texto cifrado ainda for o lido (outra
 * gravação no meio vence, e a linha fica para a próxima passada).
 *
 * Roda no worker, uma vez por partida, em segundo plano, depois de `RECIFRAR_APOS_MS`
 * de pé. Linha que não abre (chave da instalação trocada, coluna corrompida) é
 * contada e deixada como está, porque apagar segredo alheio seria pior que não
 * recifrar.
 */
import type pg from "pg";

import {
  byteaToBuffer,
  decryptKey,
  ehCifraLegada,
  encryptKey,
  type ContextoDoSegredo,
  type PropositoDoSegredo,
} from "./aes_gcm";

interface ClasseDeSegredo {
  proposito: PropositoDoSegredo;
  tabela: string;
  /** Coluna que identifica a linha no UPDATE. */
  chave: string;
  /** Expressão SQL da organização, ou `null` para segredo da instalação. */
  organizacao: string | null;
  /** As três colunas do segredo. */
  colunas: { ct: string; iv: string; tag: string };
  /** Filtro extra da linha que guarda segredo. */
  filtro?: string;
}

const CLASSES: readonly ClasseDeSegredo[] = [
  {
    proposito: "ai_provider_credentials.api_key",
    tabela: "ai_provider_credentials",
    chave: "id",
    organizacao: "organization_id",
    colunas: { ct: "api_key_encrypted", iv: "api_key_iv", tag: "api_key_tag" },
  },
  {
    proposito: "external_db_connections.password",
    tabela: "external_db_connections",
    chave: "id",
    organizacao: "organization_id",
    colunas: { ct: "password_encrypted", iv: "password_iv", tag: "password_tag" },
  },
  {
    proposito: "voip_trunk_settings.password",
    tabela: "voip_trunk_settings",
    chave: "organization_id",
    organizacao: "organization_id",
    colunas: { ct: "password_encrypted", iv: "password_iv", tag: "password_tag" },
  },
  {
    proposito: "voip_trunk_settings.elevenlabs_key",
    tabela: "voip_trunk_settings",
    chave: "organization_id",
    organizacao: "organization_id",
    colunas: { ct: "elevenlabs_key_encrypted", iv: "elevenlabs_key_iv", tag: "elevenlabs_key_tag" },
  },
  {
    proposito: "voice_user_lines.token",
    tabela: "voice_user_lines",
    chave: "id",
    organizacao: "organization_id",
    colunas: { ct: "token_encrypted", iv: "token_iv", tag: "token_tag" },
  },
  {
    proposito: "organizations.mcp_externo_chave",
    tabela: "organizations",
    chave: "id",
    organizacao: "id",
    colunas: {
      ct: "mcp_externo_chave_encrypted",
      iv: "mcp_externo_chave_iv",
      tag: "mcp_externo_chave_tag",
    },
  },
  {
    proposito: "platform_config.valor",
    tabela: "platform_config",
    chave: "chave",
    organizacao: null,
    colunas: { ct: "ciphertext", iv: "iv", tag: "tag" },
    filtro: "eh_segredo",
  },
];

const LOTE = 200;

/**
 * Quanto o worker espera de pé antes de recifrar. Três horas: a vigília do
 * `hostgator-setup-kit/agent.sh` volta a imagem sozinha nas duas horas seguintes à
 * atualização, e a imagem anterior não abre o formato novo.
 */
export const RECIFRAR_APOS_MS = 3 * 60 * 60 * 1000;

export interface ResultadoDaRecifragem {
  recifrados: number;
  /** Linhas antigas que não abriram e ficaram como estavam. */
  naoAbriram: number;
  /** Linhas que mudaram entre a leitura e a gravação. */
  mudaramNoMeio: number;
  /** Classes cuja tabela ou coluna não existe neste banco. */
  classesAusentes: number;
}

export async function recifrarSegredosLegados(pool: pg.Pool): Promise<ResultadoDaRecifragem> {
  const r: ResultadoDaRecifragem = { recifrados: 0, naoAbriram: 0, mudaramNoMeio: 0, classesAusentes: 0 };

  for (const c of CLASSES) {
    const { ct, iv, tag } = c.colunas;
    const org = c.organizacao ?? "null";
    // `octet_length(iv) = 12` é o formato antigo; o novo tem 16. Uma linha que não
    // abre fica antiga para sempre, então o cursor anda pela chave em vez de repetir.
    let depoisDe = "";
    for (;;) {
      let linhas: Array<{ k: string; org: string | null; ct: Buffer; iv: Buffer; tag: Buffer }>;
      try {
        const res = await pool.query(
          `select ${c.chave}::text as k, ${org}::text as org, ${ct} as ct, ${iv} as iv, ${tag} as tag
             from public.${c.tabela}
            where ${ct} is not null and ${iv} is not null and ${tag} is not null
              and octet_length(${iv}) = 12
              and ${c.chave}::text > $1
              ${c.filtro ? `and ${c.filtro}` : ""}
            order by ${c.chave}::text
            limit ${LOTE}`,
          [depoisDe],
        );
        linhas = res.rows;
      } catch (erro) {
        // 42P01 tabela ausente, 42703 coluna ausente: banco anterior à funcionalidade.
        const codigo = (erro as { code?: string }).code;
        if (codigo === "42P01" || codigo === "42703") {
          r.classesAusentes += 1;
          break;
        }
        throw erro;
      }
      if (linhas.length === 0) break;

      for (const l of linhas) {
        depoisDe = l.k;
        const contexto: ContextoDoSegredo = {
          proposito: c.proposito,
          organizacao: l.org,
          linha: l.k,
        };
        const antigo = { ciphertext: byteaToBuffer(l.ct), iv: byteaToBuffer(l.iv), tag: byteaToBuffer(l.tag) };
        if (!ehCifraLegada(antigo.iv)) continue;
        let claro: string;
        try {
          claro = decryptKey(antigo, contexto);
        } catch {
          r.naoAbriram += 1;
          continue;
        }
        const novo = encryptKey(claro, contexto);
        const upd = await pool.query(
          `update public.${c.tabela}
              set ${ct} = $1, ${iv} = $2, ${tag} = $3
            where ${c.chave}::text = $4 and ${iv} = $5 and ${ct} = $6`,
          [novo.ciphertext, novo.iv, novo.tag, l.k, antigo.iv, antigo.ciphertext],
        );
        if (upd.rowCount === 1) r.recifrados += 1;
        else r.mudaramNoMeio += 1;
      }
      if (linhas.length < LOTE) break;
    }
  }
  return r;
}
