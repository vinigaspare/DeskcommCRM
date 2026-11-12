import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * ANONIMIZAR APAGA O QUE FOI DITO NAS LIGAÇÕES (migration 9970).
 *
 * A 0348 apagava `voice_calls.transcript` na anonimização, e as versões
 * seguintes de `fn_lgpd_cascade_redact_contact` deixaram de apagar: o passo 7b
 * trocava só o telefone e o dono. A transcrição da ligação da IA sobrevivia, e
 * com "Gravar e transcrever" o CRM passa a guardar também o áudio das ligações
 * da equipe.
 *
 * Prova, no Postgres real e pelo COMPORTAMENTO do pedido formal:
 *   - a transcrição some; o resumo e o recado da IA, a avaliação, a anotação de
 *     quem ligou e os links da gravação saem do metadata; o resto do metadata
 *     (motivo, resultado, ramal) fica;
 *   - o áudio guardado entra na fila de remoção do Storage, no bucket certo;
 *   - caminho de áudio fora da pasta da empresa NÃO entra na fila (a fila não
 *     apaga arquivo de outra empresa por um dado escrito errado);
 *   - a ligação de OUTRO contato da mesma org fica intacta.
 *
 * A régua por coluna mora em arquivo novo porque `tests/invariants/**` antigo
 * está congelado (ver `lgpd-anonimizar-apaga-transcricao.test.ts`).
 */

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT}/postgres`,
});
afterAll(() => pool.end());
const q = (text: string, args: unknown[] = []) => pool.query(text, args);

const ORG = randomUUID();
const OUTRA_ORG = randomUUID();
const ALVO = randomUUID();
const VIZINHO = randomUUID();
const TRANSCRICAO = [
  { speaker: "equipe", text: "Oi, aqui é a Ana.", ts: "2026-11-12T15:00:00Z" },
  { speaker: "cliente", text: "Oi, sou a Maria Souza, CPF 52998224725.", ts: "2026-11-12T15:00:03Z" },
];

function metadataDe(org: string, ligacao: string, caminho = `${org}/ligacoes/${ligacao}.webm`) {
  return {
    ligacao_ia: { motivo: "retomar", resultado: "conversou", resumo: "Maria Souza quer o orçamento.", observacao: "ligar depois do almoço" },
    elevenlabs: { avaliacao: { nota: 8, ponto_forte: "Chamou a Maria pelo nome.", ponto_fraco: "Demorou." } },
    ligacao_humana: { ramal: "1045", resultado: "conversou", anotacao: "Maria pediu proposta por e-mail." },
    api4com: { ramal: "1045", gravacao: "https://listener.api4com.com/files/listen/x.mp3", fim: { duracao_s: 30 } },
    gravacao_crm: { caminho, tipo: "audio/webm", bytes: 100, origem: "navegador" },
    transcricao: { situacao: "pronta", modelo: "whisper-1" },
  };
}

const doAlvo = randomUUID();
const doAlvoForaDaPasta = randomUUID();
const doVizinho = randomUUID();

async function ligacao(id: string, contato: string, metadata: object) {
  await q(
    `insert into voice_calls(id,organization_id,contact_id,direction,peer_phone,status,provider,handled_by,transcript,metadata)
     values($1,$2,$3,'outbound','+5511987659970','ended','sip','human',$4::jsonb,$5::jsonb)`,
    [id, ORG, contato, JSON.stringify(TRANSCRICAO), JSON.stringify(metadata)],
  );
}

beforeAll(async () => {
  for (const org of [ORG, OUTRA_ORG]) {
    await q("insert into organizations(id,slug,legal_name,display_name) values($1::uuid,$1::text,'Ligações LGPD','Ligações LGPD')", [org]);
  }
  await q("insert into contacts(id,organization_id,name,display_name,phone_number) values($1,$2,'Maria','Maria','+5511987659970')", [ALVO, ORG]);
  await q("insert into contacts(id,organization_id,name,display_name,phone_number) values($1,$2,'Vizinho','Vizinho','+5511987659971')", [VIZINHO, ORG]);
  await ligacao(doAlvo, ALVO, metadataDe(ORG, doAlvo));
  // Um caminho que aponta para a pasta de OUTRA empresa: a fila não pode recebê-lo.
  await ligacao(doAlvoForaDaPasta, ALVO, metadataDe(ORG, doAlvoForaDaPasta, `${OUTRA_ORG}/ligacoes/${doAlvoForaDaPasta}.webm`));
  await ligacao(doVizinho, VIZINHO, metadataDe(ORG, doVizinho));
});

describe("LGPD: anonimizar apaga o que foi dito nas ligações (9970)", () => {
  it("antes: as ligações guardam texto e áudio — o experimento tem massa", async () => {
    const r = await q("select count(*)::int as n from voice_calls where organization_id=$1 and transcript is not null", [ORG]);
    expect(r.rows[0].n).toBe(3);
  });

  it("⭐ o pedido formal apaga a transcrição e os textos livres, e mantém o resto do metadata", async () => {
    await q("select public.fn_lgpd_cascade_redact_contact($1,$2,null)", [ORG, ALVO]);
    const { rows } = await q("select transcript, metadata, peer_phone from voice_calls where id=$1", [doAlvo]);
    const l = rows[0];
    expect(l.transcript).toBeNull();
    expect(l.peer_phone).not.toBe("+5511987659970");
    expect(l.metadata.gravacao_crm).toBeUndefined();
    expect(l.metadata.transcricao).toBeUndefined();
    expect(l.metadata.ligacao_ia).toEqual({ motivo: "retomar", resultado: "conversou" });
    expect(l.metadata.elevenlabs).toEqual({});
    expect(l.metadata.ligacao_humana).toEqual({ ramal: "1045", resultado: "conversou" });
    expect(l.metadata.api4com).toEqual({ ramal: "1045" });
  });

  it("⭐ o áudio guardado entra na fila de remoção do Storage, e o de fora da pasta da empresa não", async () => {
    const { rows } = await q("select bucket, object_path from storage_redaction_queue where organization_id=$1 order by object_path", [ORG]);
    expect(rows).toEqual([{ bucket: "whatsapp-media", object_path: `${ORG}/ligacoes/${doAlvo}.webm` }]);
  });

  it("a ligação de outro contato da mesma empresa fica intacta", async () => {
    const { rows } = await q("select transcript, metadata from voice_calls where id=$1", [doVizinho]);
    expect(rows[0].transcript).toEqual(TRANSCRICAO);
    expect(rows[0].metadata.gravacao_crm.caminho).toBe(`${ORG}/ligacoes/${doVizinho}.webm`);
    expect(rows[0].metadata.ligacao_ia.resumo).toBe("Maria Souza quer o orçamento.");
  });
});
