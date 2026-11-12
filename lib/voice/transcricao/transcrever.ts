/**
 * NAUTILUS: a transcrição das ligações que a equipe fez pelo CRM, com o áudio
 * guardado no armazenamento da própria empresa.
 *
 * A rodada do cron `transcricao-de-ligacoes` pega as ligações atendidas e já
 * fechadas das empresas que ligaram "Gravar e transcrever" (Chamadas):
 *
 *  1. o áudio: o que o navegador mandou (ligação pelo WhatsApp) ou a gravação da
 *     API4COM ("Eu ligo"), copiada para `whatsapp-media/<empresa>/ligacoes/`,
 *     porque o link da API4COM abre sem senha e some quando a conta acaba;
 *  2. os lados: equipe no canal esquerdo, cliente no direito (`canais.ts`);
 *  3. as falas: cada lado cortado nos silêncios e cada fala transcrita pela
 *     escada da empresa (`transcritor.ts`);
 *  4. o texto: as falas intercaladas pelo tempo (`turnos.ts`) em
 *     `voice_calls.transcript`, e a situação em `metadata.transcricao`.
 *
 * Gravação da API4COM que ainda não ficou pronta (404) tenta de novo depois,
 * sem contar como falha. Falha de verdade tenta 3 vezes, de hora em hora.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type pg from "pg";

import { audit } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";

import { buscarGravacao, enderecoDaGravacao } from "../api4com/cliente";
import { falasDoLado, separarLados } from "./canais";
import { lerConfigDaTranscricao } from "./config";
import { montarTranscritorDaLigacao, type ResultadoDoTranscritor } from "./transcritor";
import { intercalarTurnos, LADOS, type Lado, type TrechoTranscrito } from "./turnos";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export const BUCKET_DAS_GRAVACOES = "whatsapp-media";
const POR_RODADA = 2;
const TENTATIVAS = 3;
const ESPERA_DEPOIS_DE_FALHA_MS = 60 * 60_000;
const ESPERA_DA_GRAVACAO_MS = 5 * 60_000;
/** Ligação pelo WhatsApp sem áudio do navegador depois disto: não vem mais. */
const PRAZO_DO_AUDIO_DO_NAVEGADOR_MS = 15 * 60_000;
const JANELA_MS = 2 * 24 * 60 * 60_000;

export interface GravacaoNoCrm {
  caminho: string;
  tipo: string;
  bytes: number;
  guardada_em: string;
  origem: "api4com" | "navegador";
}

export type SituacaoDaTranscricao = "pronta" | "falhou" | "sem_audio" | "sem_transcritor" | "barrada";

export interface MetadadoDaTranscricao {
  situacao: SituacaoDaTranscricao;
  feita_em?: string;
  provider?: string;
  modelo?: string;
  segundos?: number;
  tentativas?: number;
  proxima_em?: string | null;
  motivo?: string | null;
}

export function lerGravacaoNoCrm(metadata: unknown): GravacaoNoCrm | null {
  const g = (metadata as { gravacao_crm?: unknown } | null)?.gravacao_crm;
  return g && typeof g === "object" && typeof (g as GravacaoNoCrm).caminho === "string" ? (g as GravacaoNoCrm) : null;
}

export function lerTranscricao(metadata: unknown): MetadadoDaTranscricao | null {
  const t = (metadata as { transcricao?: unknown } | null)?.transcricao;
  return t && typeof t === "object" ? (t as MetadadoDaTranscricao) : null;
}

/** O arquivo é mesmo o áudio que o navegador grava? webm começa pelo cabeçalho EBML; ogg, por "OggS". */
export function ehAudioDaLigacao(bytes: Buffer, tipo: string): boolean {
  if (tipo === "audio/webm") return bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3;
  if (tipo === "audio/ogg") return bytes.subarray(0, 4).toString("latin1") === "OggS";
  return false;
}

/** O caminho do áudio de uma ligação: sempre dentro da pasta da empresa. */
export function caminhoDaGravacao(orgId: string, ligacaoId: string, extensao: "mp3" | "webm"): string {
  return `${orgId}/ligacoes/${ligacaoId}.${extensao}`;
}

export interface LigacaoParaTranscrever {
  id: string;
  organization_id: string;
  provider: string;
  handled_by: string | null;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  metadata: Record<string, unknown> | null;
}

export interface DepsDaTranscricao {
  montarTranscritor: (orgId: string) => Promise<ResultadoDoTranscritor>;
  baixar: (caminho: string) => Promise<Buffer>;
  subir: (caminho: string, audio: Buffer, tipo: string) => Promise<void>;
  gravacaoDaApi4com: (url: URL) => Promise<{ status: number; audio: Buffer | null; tipo: string }>;
  separar?: typeof separarLados;
  falas?: typeof falasDoLado;
  agora?: () => Date;
}

export function depsPadrao(admin: Admin, pool: pg.Pool): DepsDaTranscricao {
  return {
    montarTranscritor: (orgId) => montarTranscritorDaLigacao(pool, orgId),
    baixar: async (caminho) => {
      const { data, error } = await admin.storage.from(BUCKET_DAS_GRAVACOES).download(caminho);
      if (error || !data) throw new Error(`áudio da ligação não baixado: ${error?.message ?? "vazio"}`);
      return Buffer.from(await data.arrayBuffer());
    },
    subir: async (caminho, audio, tipo) => {
      const { error } = await admin.storage.from(BUCKET_DAS_GRAVACOES).upload(caminho, audio, { contentType: tipo, upsert: true });
      if (error) throw new Error(`áudio da ligação não guardado: ${error.message}`);
    },
    gravacaoDaApi4com: async (url) => {
      const r = await buscarGravacao(url, null);
      if (!r.ok) return { status: r.status, audio: null, tipo: "" };
      return { status: 200, audio: Buffer.from(await r.arrayBuffer()), tipo: r.headers.get("content-type")?.startsWith("audio/") ? r.headers.get("content-type")! : "audio/mpeg" };
    },
  };
}

async function juntar(admin: Admin, l: LigacaoParaTranscrever, parcial: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const metadata = { ...(l.metadata ?? {}), ...parcial };
  const { error } = await admin
    .from("voice_calls")
    .update({ metadata, ...extra })
    .eq("id", l.id)
    .eq("organization_id", l.organization_id);
  if (error) throw new Error(`ligação não atualizada: ${error.message}`);
  l.metadata = metadata;
}

export type DesfechoDaLigacao = "pronta" | "esperando_gravacao" | "sem_audio" | "sem_transcritor" | "barrada" | "falhou";

/** Transcreve uma ligação. Não lança: o desfecho fica na própria ligação. */
export async function transcreverLigacao(admin: Admin, l: LigacaoParaTranscrever, deps: DepsDaTranscricao): Promise<DesfechoDaLigacao> {
  const agora = (deps.agora ?? (() => new Date()))();
  const anterior = lerTranscricao(l.metadata);
  const tentativas = (anterior?.tentativas ?? 0) + 1;
  try {
    // 1. O áudio.
    let gravacao = lerGravacaoNoCrm(l.metadata);
    let audio: Buffer | null = null;
    if (gravacao) {
      audio = await deps.baixar(gravacao.caminho);
    } else if (l.provider === "sip") {
      const url = enderecoDaGravacao((l.metadata as { api4com?: { gravacao?: unknown } } | null)?.api4com?.gravacao);
      if (!url) {
        await juntar(admin, l, { transcricao: { situacao: "sem_audio", feita_em: agora.toISOString(), motivo: "a API4COM não mandou gravação" } });
        return "sem_audio";
      }
      const r = await deps.gravacaoDaApi4com(url);
      if (!r.audio) {
        // A gravação leva alguns minutos para ficar pronta depois do fim.
        await juntar(admin, l, {
          transcricao: { situacao: "falhou", tentativas: anterior?.tentativas ?? 0, proxima_em: new Date(agora.getTime() + ESPERA_DA_GRAVACAO_MS).toISOString(), motivo: `gravação ainda não pronta (${r.status})` },
        });
        return "esperando_gravacao";
      }
      audio = r.audio;
      gravacao = { caminho: caminhoDaGravacao(l.organization_id, l.id, "mp3"), tipo: r.tipo, bytes: audio.length, guardada_em: agora.toISOString(), origem: "api4com" };
      await deps.subir(gravacao.caminho, audio, gravacao.tipo);
      await juntar(admin, l, { gravacao_crm: gravacao });
    } else {
      const fim = l.ended_at ? new Date(l.ended_at).getTime() : agora.getTime();
      if (agora.getTime() - fim < PRAZO_DO_AUDIO_DO_NAVEGADOR_MS) return "esperando_gravacao";
      await juntar(admin, l, { transcricao: { situacao: "sem_audio", feita_em: agora.toISOString(), motivo: "o navegador de quem ligou não mandou o áudio" } });
      return "sem_audio";
    }

    // 2. Quem ouve.
    const quem = await deps.montarTranscritor(l.organization_id);
    if (!quem.ok) {
      const situacao: SituacaoDaTranscricao = quem.barradoPeloTeto ? "barrada" : "sem_transcritor";
      await juntar(admin, l, { transcricao: { situacao, feita_em: agora.toISOString(), motivo: quem.motivo } });
      return situacao;
    }

    // 3. Os lados e as falas.
    const inicio = Date.now();
    const lados = await (deps.separar ?? separarLados)(audio);
    const trechos: Record<Lado, TrechoTranscrito[]> = { equipe: [], cliente: [] };
    let segundos = 0;
    for (const lado of LADOS) {
      const falas = await (deps.falas ?? falasDoLado)(lados[lado]);
      for (const f of falas) {
        const texto = (await quem.transcritor.transcrever(f.audio, "audio/mpeg")).trim();
        segundos += f.fimS - f.inicioS;
        if (texto) trechos[lado].push({ inicioS: f.inicioS, texto });
      }
    }
    await quem.transcritor.registrarCusto(Math.round(segundos), Date.now() - inicio);

    // 4. O texto.
    const turnos = intercalarTurnos(trechos, new Date(l.answered_at ?? l.started_at));
    await juntar(
      admin,
      l,
      {
        transcricao: {
          situacao: "pronta",
          feita_em: new Date().toISOString(),
          provider: quem.transcritor.provider,
          modelo: quem.transcritor.modelo,
          segundos: Math.round(segundos),
          tentativas,
          proxima_em: null,
          motivo: null,
        },
      },
      { transcript: turnos },
    );
    await audit({
      action: "call_transcription.saved",
      organizationId: l.organization_id,
      resourceType: "voice_calls",
      resourceId: l.id,
      bypassedRls: true,
      metadata: { turnos: turnos.length, segundos: Math.round(segundos), modelo: quem.transcritor.modelo, origem: gravacao?.origem ?? null },
    });
    return "pronta";
  } catch (err) {
    const motivo = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    logger.warn("[ligacao/transcricao] ligação não transcrita", { voice_call_id: l.id, tentativas, error: motivo });
    try {
      await juntar(admin, l, {
        transcricao: {
          situacao: "falhou",
          tentativas,
          proxima_em: tentativas >= TENTATIVAS ? null : new Date(agora.getTime() + ESPERA_DEPOIS_DE_FALHA_MS).toISOString(),
          motivo,
        },
      });
    } catch {
      // A próxima rodada tenta de novo.
    }
    return "falhou";
  }
}

/** Ligação que a rodada deve pegar agora. */
export function precisaTranscrever(l: LigacaoParaTranscrever, agora: Date): boolean {
  const t = lerTranscricao(l.metadata);
  if (!t) return true;
  if (t.situacao !== "falhou" || !t.proxima_em) return false;
  return new Date(t.proxima_em).getTime() <= agora.getTime();
}

export interface RodadaDaTranscricao {
  verificadas: number;
  prontas: number;
  sem_audio: number;
  falharam: number;
  esperando: number;
}

export async function rodarTranscricaoDasLigacoes(admin: Admin, deps: DepsDaTranscricao, agora = new Date()): Promise<RodadaDaTranscricao> {
  const r: RodadaDaTranscricao = { verificadas: 0, prontas: 0, sem_audio: 0, falharam: 0, esperando: 0 };
  const { data: orgs, error: erroOrgs } = await admin
    .from("organizations")
    .select("id, settings")
    .eq("settings->transcricao_de_ligacoes->>ligada", "true");
  if (erroOrgs) throw new Error(`empresas com transcrição: ${erroOrgs.message}`);
  const paradas = new Set(await idsDeOrgsParadas(admin));
  const ligadas = ((orgs ?? []) as Array<{ id: string; settings: unknown }>)
    .filter((o) => lerConfigDaTranscricao(o.settings).ligada && !paradas.has(o.id))
    .map((o) => o.id);
  if (ligadas.length === 0) return r;

  const { data, error } = await admin
    .from("voice_calls")
    .select("id, organization_id, provider, handled_by, started_at, answered_at, ended_at, metadata")
    .in("organization_id", ligadas)
    .eq("status", "ended")
    .not("answered_at", "is", null)
    .in("provider", ["sip", "wacalls"])
    .gte("created_at", new Date(agora.getTime() - JANELA_MS).toISOString())
    .order("ended_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(`ligações para transcrever: ${error.message}`);
  // A da IA tem a transcrição da conversa; só a de gente passa por aqui.
  const fila = ((data ?? []) as LigacaoParaTranscrever[])
    .filter((l) => (l.provider === "sip" ? l.handled_by === "human" : true))
    .filter((l) => precisaTranscrever(l, agora))
    .slice(0, POR_RODADA);

  for (const l of fila) {
    r.verificadas += 1;
    const d = await transcreverLigacao(admin, l, { ...deps, agora: () => agora });
    if (d === "pronta") r.prontas += 1;
    else if (d === "sem_audio") r.sem_audio += 1;
    else if (d === "esperando_gravacao") r.esperando += 1;
    else r.falharam += 1;
  }
  return r;
}
