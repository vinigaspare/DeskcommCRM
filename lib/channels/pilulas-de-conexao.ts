/**
 * NAUTILUS, base E: AS PÍLULAS DE CONEXÃO DO CABEÇALHO DE CONVERSAS (DESIGN.md 8).
 *
 * "WhatsApp conectado", "Instagram conectado": uma pílula por marca de canal que
 * a empresa tem, com o pior estado entre os canais daquela marca. É o sinal de
 * relance de que as mensagens estão chegando, sem abrir Conexões.
 *
 * Regras:
 * - Canal pausado pelo operador não derruba a pílula: pausa é escolha, não
 *   queda. Só quando TODOS os canais da marca estão pausados ela diz "pausado".
 * - Um canal caído vence: é o que a pessoa precisa ver na hora.
 * - Marca sem canal não ganha pílula. Lista que não carregou não ganha nenhuma:
 *   dizer "fora do ar" a quem está no ar é pior que não dizer nada.
 *
 * A marca vem de `channelBrand`, que mora na fronteira de canais: este arquivo
 * não conhece transporte.
 */
import { canalDesativado } from "@/lib/channels/desativado";
import { channelBrand } from "@/lib/channels/presentation";

export type EstadoDaPilula = "ok" | "atencao" | "fora";

export interface PilulaDeConexao {
  /** Texto em português, chave do dicionário. */
  rotulo: string;
  estado: EstadoDaPilula;
}

interface CanalLido {
  provider?: string | null;
  social_platform?: string | null;
  status: string;
  metadata?: unknown;
}

type Marca = "whatsapp" | "instagram";
type Situacao = "conectado" | "conectando" | "fora" | "pausado";

/** Cada texto escrito por extenso: a cerca de espanhol lê esta tabela. */
const ROTULO: Record<Marca, Record<Situacao, string>> = {
  whatsapp: {
    conectado: "WhatsApp conectado",
    conectando: "WhatsApp conectando",
    fora: "WhatsApp fora do ar",
    pausado: "WhatsApp pausado",
  },
  instagram: {
    conectado: "Instagram conectado",
    conectando: "Instagram conectando",
    fora: "Instagram fora do ar",
    pausado: "Instagram pausado",
  },
};

const ESTADO: Record<Situacao, EstadoDaPilula> = {
  conectado: "ok",
  conectando: "atencao",
  pausado: "atencao",
  fora: "fora",
};

const ORDEM: readonly Marca[] = ["whatsapp", "instagram"];

function situacao(canais: readonly CanalLido[]): Situacao {
  const ativos = canais.filter((c) => !canalDesativado(c.metadata));
  if (ativos.length === 0) return "pausado";
  if (ativos.some((c) => c.status === "FAILED" || c.status === "STOPPED")) return "fora";
  if (ativos.some((c) => c.status !== "WORKING")) return "conectando";
  return "conectado";
}

export function conexoesDoCabecalho(canais: readonly CanalLido[] | undefined): PilulaDeConexao[] {
  if (!canais || canais.length === 0) return [];
  const pilulas: PilulaDeConexao[] = [];
  for (const marca of ORDEM) {
    const daMarca = canais.filter((c) => channelBrand(c) === marca);
    if (daMarca.length === 0) continue;
    const s = situacao(daMarca);
    pilulas.push({ rotulo: ROTULO[marca][s], estado: ESTADO[s] });
  }
  return pilulas;
}

/** Todos os textos possíveis, para o teste de espanhol conferir um por um. */
export const ROTULOS_DAS_PILULAS: readonly string[] = ORDEM.flatMap((m) => Object.values(ROTULO[m]));
