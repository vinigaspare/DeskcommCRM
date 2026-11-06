import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_ADMIN,
  GOV_AGENT_A,
  GOV_AGENT_B,
  GOV_CONTACT_2,
  GOV_CONV_AGENT_B,
  GOV_MANAGER,
  GOV_ORG,
  GOV_PIPELINE,
  GOV_SESSION,
  GOV_STAGE,
  GOV_VIEWER,
  countAs,
  seedGov,
  sql,
  writeCountAs,
} from "./gov-helpers";

/**
 * A LEITURA SEGUE O PAPEL E A VISIBILIDADE (migration 9935).
 *
 * A rota e a tela já diziam quem vê o quê. A REST, que fala direto com o JWT da
 * sessão, não passava por elas. Regra que vale daqui em diante: cópia de conversa
 * segue a conversa, o que pertence a um negócio segue o negócio, e o que a rota dá
 * a gerente o banco também só dá a gerente.
 *
 * A empresa está em `visibility_mode = own`, o modo mais estrito. A conversa e o
 * negócio são de `GOV_AGENT_B`; `GOV_AGENT_A` é o colega de fora. Cada caso mede o
 * caminho recusado e, ao lado, o legítimo, porque policy que fecha tudo também
 * passaria.
 */
const P = "e1e1e1e1";
const id = (grupo: string, n: number) => `${P}-${grupo}-4000-8000-${String(n).padStart(12, "0")}`;

const FORA = GOV_AGENT_A;
const DONO = GOV_AGENT_B;
const PARTICIPANTE = id("0001", 1);
const OUTRA_ORG = id("0002", 1);
const ADMIN_OUTRA = id("0001", 2);

const CASO = id("0003", 1);
const AVISO_PESSOAL = id("0004", 1);
const AVISO_DA_EMPRESA = id("0004", 2);
const AVISO_APAGAVEL = id("0004", 3);
const CHECKPOINT = id("0005", 1);
const CHECKPOINT_SEM_CONVERSA = id("0005", 2);
const DADO_COM_CONVERSA = id("0006", 1);
const DADO_SEM_CONVERSA = id("0006", 2);
const LIGACAO_SIP = id("0007", 1);
const LIGACAO_WHATSAPP = id("0007", 2);
const REGRA = id("0008", 1);
const WEBHOOK = id("0009", 1);
const EXCLUSAO = id("000a", 1);
const NEGOCIO = id("000b", 1);
const PROPOSTA_ENVIADA = id("000c", 1);
const PROPOSTA_RASCUNHO = id("000c", 2);
const PROPOSTA_SEM_NEGOCIO = id("000c", 3);
const RETOMADA = id("000d", 1);
const PDF = `${GOV_ORG}/${PROPOSTA_ENVIADA}.pdf`;

/** O erro do banco, ou `ok` se passou. Para o que é recusado pelo privilégio, não pela RLS. */
function erroDe(userId: string, corpo: string): string {
  try {
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
      ${corpo}
    `);
    return "ok";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

beforeAll(() => {
  seedGov();
  sql(`
    update public.organizations set settings = coalesce(settings, '{}'::jsonb) || '{"visibility_mode":"own"}'::jsonb
      where id = '${GOV_ORG}';

    insert into auth.users (id, email) values
      ('${PARTICIPANTE}', 'lote1-participante@invariant.test'),
      ('${ADMIN_OUTRA}', 'lote1-admin-b@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${OUTRA_ORG}', 'lote1-outra', 'Outra', 'Outra') on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${PARTICIPANTE}', '${GOV_ORG}', 'agent', now()),
      ('${ADMIN_OUTRA}', '${OUTRA_ORG}', 'admin', now())
      on conflict do nothing;
    insert into public.conversation_participants (organization_id, conversation_id, user_id)
      values ('${GOV_ORG}', '${GOV_CONV_AGENT_B}', '${PARTICIPANTE}') on conflict do nothing;

    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, owner_user_id, contact_id)
      values ('${NEGOCIO}', '${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_STAGE}', 'Negócio fictício', '${DONO}', '${GOV_CONTACT_2}')
      on conflict do nothing;

    insert into public.agent_cases (id, organization_id, conversation_id, title, summary, blocker, context_snapshot)
      values ('${CASO}', '${GOV_ORG}', '${GOV_CONV_AGENT_B}', 'Título fictício', 'Resumo fictício', 'Bloqueio fictício',
              '{"last_messages":[{"direction":"inbound","body":"fala fictícia"}]}'::jsonb)
      on conflict do nothing;
    insert into public.agent_case_events (organization_id, case_id, kind, actor_kind, body)
      values ('${GOV_ORG}', '${CASO}', 'human_replied', 'human', 'resposta fictícia');

    insert into public.agent_inbox_items (id, organization_id, para_user_id, kind, title, ref_kind, ref_id) values
      ('${AVISO_PESSOAL}', '${GOV_ORG}', '${DONO}', 'task_due', 'Tarefa fictícia', 'task', '${id("0004", 9)}'),
      ('${AVISO_APAGAVEL}', '${GOV_ORG}', '${DONO}', 'task_overdue', 'Tarefa fictícia 2', 'task', '${id("0004", 8)}'),
      ('${AVISO_DA_EMPRESA}', '${GOV_ORG}', null, 'other', 'Aviso da empresa', null, null)
      on conflict do nothing;

    insert into public.lead_checkpoints (id, organization_id, contact_id, conversation_id, rolling_summary, next_action) values
      ('${CHECKPOINT}', '${GOV_ORG}', '${GOV_CONTACT_2}', '${GOV_CONV_AGENT_B}', 'resumo fictício', 'passo fictício'),
      ('${CHECKPOINT_SEM_CONVERSA}', '${GOV_ORG}', '${GOV_CONTACT_2}', null, 'retomada fictícia', null)
      on conflict do nothing;

    insert into public.contact_field_proposals
        (id, organization_id, contact_id, conversation_id, campo, valor_proposto, trecho, expires_at) values
      ('${DADO_COM_CONVERSA}', '${GOV_ORG}', '${GOV_CONTACT_2}', '${GOV_CONV_AGENT_B}', 'email', 'a@exemplo.test', 'trecho fictício 1', now() + interval '7 days'),
      ('${DADO_SEM_CONVERSA}', '${GOV_ORG}', '${GOV_CONTACT_2}', null, 'name', 'Nome Fictício', 'trecho fictício 2', now() + interval '7 days')
      on conflict do nothing;

    insert into public.voice_calls
        (id, organization_id, provider, direction, status, peer_phone, contact_id, lead_id, handled_by, owner_user_id, transcript, metadata)
      values ('${LIGACAO_SIP}', '${GOV_ORG}', 'sip', 'outbound', 'ended', '+5500000000001', '${GOV_CONTACT_2}', '${NEGOCIO}', 'ai', '${FORA}',
              '[{"role":"cliente","text":"fala fictícia"}]'::jsonb, '{"ligacao_ia":{"resumo":"resumo fictício"}}'::jsonb)
      on conflict do nothing;
    insert into public.voice_calls
        (id, organization_id, channel_session_id, provider, wacalls_call_id, direction, status, peer_phone)
      values ('${LIGACAO_WHATSAPP}', '${GOV_ORG}', '${GOV_SESSION}', 'wacalls', 'lote1-chamada', 'inbound', 'ringing', '+5500000000002')
      on conflict do nothing;

    insert into public.automation_rules (id, organization_id, name, trigger_event, actions)
      values ('${REGRA}', '${GOV_ORG}', 'Regra fictícia', 'lead.created',
              '[{"type":"call_webhook","config":{"url":"https://ficticio.invalid/hook","secret_enc":"deadbeef"}}]'::jsonb)
      on conflict do nothing;

    insert into public.webhook_events_log (id, organization_id, provider, raw_body, status)
      values ('${WEBHOOK}', '${GOV_ORG}', 'generic', '{"nome":"fictício"}', 'received') on conflict do nothing;

    insert into public.campaign_suppressions (id, organization_id, recipient_address_hash, address_tail, source)
      values ('${EXCLUSAO}', '${GOV_ORG}', 'hash-ficticio', '4321', 'manual') on conflict do nothing;

    insert into public.crm_proposals (id, organization_id, lead_id, contact_id, titulo, status, total_cents, pdf_path) values
      ('${PROPOSTA_ENVIADA}', '${GOV_ORG}', '${NEGOCIO}', '${GOV_CONTACT_2}', 'Proposta enviada', 'enviada', 100, '${PDF}'),
      ('${PROPOSTA_RASCUNHO}', '${GOV_ORG}', '${NEGOCIO}', '${GOV_CONTACT_2}', 'Rascunho', 'rascunho', 100, null),
      ('${PROPOSTA_SEM_NEGOCIO}', '${GOV_ORG}', null, '${GOV_CONTACT_2}', 'Sem negócio', 'rascunho', 100, null)
      on conflict do nothing;
    insert into public.crm_proposal_items (organization_id, proposal_id, descricao, quantidade, preco_unitario_cents, position)
      values ('${GOV_ORG}', '${PROPOSTA_RASCUNHO}', 'Item fictício', 1, 100, 1000);
    alter table storage.objects enable row level security;
    grant select on storage.objects to authenticated;
    insert into storage.objects (bucket_id, name) values ('propostas', '${PDF}');

    insert into public.crm_lead_reactivations (id, lead_id, organization_id, status, draft, expires_at)
      values ('${RETOMADA}', '${NEGOCIO}', '${GOV_ORG}', 'pending', 'rascunho fictício', now() + interval '7 days')
      on conflict do nothing;
  `);
});

describe("caso e eventos seguem a conversa", () => {
  const caso = `select count(*) from public.agent_cases where id = '${CASO}';`;
  const eventos = `select count(*) from public.agent_case_events where case_id = '${CASO}';`;

  it("colega de fora não lê o caso nem os eventos", () => {
    expect(countAs(FORA, `select count(*) from public.conversations where id = '${GOV_CONV_AGENT_B}';`)).toBe(0);
    expect(countAs(FORA, caso)).toBe(0);
    expect(countAs(FORA, eventos)).toBe(0);
  });

  it("dono, participante, gerente e viewer seguem lendo", () => {
    for (const quem of [DONO, PARTICIPANTE, GOV_MANAGER, GOV_VIEWER]) {
      expect(countAs(quem, caso)).toBe(1);
      expect(countAs(quem, eventos)).toBe(1);
    }
  });

  it("outra empresa não lê", () => {
    expect(countAs(ADMIN_OUTRA, caso)).toBe(0);
    expect(countAs(ADMIN_OUTRA, eventos)).toBe(0);
  });
});

describe("aviso com destinatário é só daquela pessoa", () => {
  const pessoal = `select count(*) from public.agent_inbox_items where id = '${AVISO_PESSOAL}';`;
  const resolve = (aviso: string) =>
    `update public.agent_inbox_items set status = 'resolved', resolved_at = now() where id = '${aviso}'`;

  it("colega e viewer não leem, não resolvem e não apagam", () => {
    for (const quem of [FORA, GOV_VIEWER, GOV_MANAGER]) {
      expect(countAs(quem, pessoal)).toBe(0);
      expect(writeCountAs(quem, resolve(AVISO_APAGAVEL))).toBe(0);
      expect(writeCountAs(quem, `delete from public.agent_inbox_items where id = '${AVISO_APAGAVEL}'`)).toBe(0);
    }
  });

  it("viewer não mexe no aviso da empresa, e atendente mexe", () => {
    expect(countAs(GOV_VIEWER, `select count(*) from public.agent_inbox_items where id = '${AVISO_DA_EMPRESA}';`)).toBe(1);
    expect(writeCountAs(GOV_VIEWER, resolve(AVISO_DA_EMPRESA))).toBe(0);
    expect(writeCountAs(FORA, resolve(AVISO_DA_EMPRESA))).toBe(1);
  });

  it("ninguém cria aviso em nome de um colega", () => {
    const cria = (para: string) => `insert into public.agent_inbox_items (organization_id, para_user_id, kind, title)
      values ('${GOV_ORG}', '${para}', 'other', 'Forjado')`;
    expect(writeCountAs(FORA, cria(DONO))).toBe(0);
    expect(writeCountAs(FORA, cria(FORA))).toBe(1);
  });

  it("o destinatário lê e resolve o dele", () => {
    expect(countAs(DONO, pessoal)).toBe(1);
    expect(writeCountAs(DONO, resolve(AVISO_PESSOAL))).toBe(1);
  });
});

describe("resumo da IA segue a conversa", () => {
  const le = (linha: string) => `select count(*) from public.lead_checkpoints where id = '${linha}';`;
  const cria = `insert into public.lead_checkpoints (organization_id, contact_id, rolling_summary)
    values ('${GOV_ORG}', '${GOV_CONTACT_2}', 'forjado fictício')`;

  it("colega de fora não lê, com ou sem conversa na linha", () => {
    expect(countAs(FORA, le(CHECKPOINT))).toBe(0);
    expect(countAs(FORA, le(CHECKPOINT_SEM_CONVERSA))).toBe(0);
  });

  it("dono e gerente seguem lendo", () => {
    for (const quem of [DONO, GOV_MANAGER]) {
      expect(countAs(quem, le(CHECKPOINT))).toBe(1);
      expect(countAs(quem, le(CHECKPOINT_SEM_CONVERSA))).toBe(1);
    }
  });

  it("viewer e colega de fora não gravam, e a retomada do dono grava", () => {
    expect(writeCountAs(GOV_VIEWER, cria)).toBe(0);
    expect(writeCountAs(FORA, cria)).toBe(0);
    expect(writeCountAs(DONO, cria)).toBe(1);
  });

  it("a sessão não altera nem apaga", () => {
    const altera = `update public.lead_checkpoints set rolling_summary = 'x' where id = '${CHECKPOINT}';`;
    expect(erroDe(DONO, altera)).toContain("permission denied");
    expect(erroDe(GOV_ADMIN, `delete from public.lead_checkpoints where id = '${CHECKPOINT}';`)).toContain("permission denied");
  });
});

describe("trecho do cliente segue a conversa de origem", () => {
  const le = (linha: string) => `select count(*) from public.contact_field_proposals where id = '${linha}';`;

  it("colega de fora não lê nem decide", () => {
    expect(countAs(FORA, le(DADO_COM_CONVERSA))).toBe(0);
    expect(countAs(FORA, le(DADO_SEM_CONVERSA))).toBe(0);
    expect(
      writeCountAs(FORA, `update public.contact_field_proposals set status = 'dismissed', decided_at = now() where id = '${DADO_COM_CONVERSA}'`),
    ).toBe(0);
  });

  it("dono, viewer e gerente seguem lendo", () => {
    for (const quem of [DONO, GOV_VIEWER, GOV_MANAGER]) {
      expect(countAs(quem, le(DADO_COM_CONVERSA))).toBe(1);
      expect(countAs(quem, le(DADO_SEM_CONVERSA))).toBe(1);
    }
  });

  it("viewer não decide e o dono decide", () => {
    const decide = `update public.contact_field_proposals set status = 'dismissed', decided_at = now() where id = '${DADO_SEM_CONVERSA}'`;
    expect(writeCountAs(GOV_VIEWER, decide)).toBe(0);
    expect(writeCountAs(DONO, decide)).toBe(1);
  });

  it("outra empresa não lê", () => {
    expect(countAs(ADMIN_OUTRA, le(DADO_COM_CONVERSA))).toBe(0);
  });
});

describe("transcrição de ligação é de gerente", () => {
  const sip = `select count(*) from public.voice_calls where id = '${LIGACAO_SIP}' and transcript is not null;`;
  const whatsapp = `select count(*) from public.voice_calls where id = '${LIGACAO_WHATSAPP}';`;

  it("viewer e atendente não leem a linha SIP, nem o dono dela", () => {
    expect(countAs(GOV_VIEWER, sip)).toBe(0);
    expect(countAs(DONO, sip)).toBe(0);
    expect(countAs(FORA, sip)).toBe(0);
  });

  it("gerente lê a transcrição", () => {
    expect(countAs(GOV_MANAGER, sip)).toBe(1);
    expect(countAs(GOV_ADMIN, sip)).toBe(1);
  });

  it("a ligação do WhatsApp segue por empresa, porque o aviso em tempo real depende dela", () => {
    for (const quem of [GOV_VIEWER, DONO, FORA, GOV_MANAGER]) expect(countAs(quem, whatsapp)).toBe(1);
    expect(countAs(ADMIN_OUTRA, whatsapp)).toBe(0);
  });

  it("escrever segue com o papel de quem atende", () => {
    const abre = (quem: string, n: number) => `insert into public.voice_calls
        (organization_id, channel_session_id, provider, wacalls_call_id, direction, status, peer_phone, created_by, owner_user_id)
      values ('${GOV_ORG}', '${GOV_SESSION}', 'wacalls', 'lote1-${n}', 'outbound', 'starting', '+5500000000003', '${quem}', '${quem}')`;
    expect(writeCountAs(GOV_VIEWER, abre(GOV_VIEWER, 1))).toBe(0);
    expect(writeCountAs(DONO, abre(DONO, 2))).toBe(1);
  });

  it("não sobra policy `for all`, que concedia a leitura junto", () => {
    expect(sql(`select count(*) from pg_policies where tablename = 'voice_calls' and cmd = 'ALL' and permissive = 'PERMISSIVE';`)).toBe("0");
  });
});

describe("automação é de gerente", () => {
  const regra = `select count(*) from public.automation_rules where id = '${REGRA}';`;

  it("viewer e atendente não leem", () => {
    expect(countAs(GOV_VIEWER, regra)).toBe(0);
    expect(countAs(DONO, regra)).toBe(0);
  });

  it("gerente e admin leem, e admin de outra empresa não", () => {
    expect(countAs(GOV_MANAGER, regra)).toBe(1);
    expect(countAs(GOV_ADMIN, regra)).toBe(1);
    expect(countAs(ADMIN_OUTRA, regra)).toBe(0);
  });
});

describe("corpo cru de webhook é de gerente", () => {
  const corpo = `select count(*) from public.webhook_events_log where id = '${WEBHOOK}';`;

  it("viewer e atendente não leem", () => {
    expect(countAs(GOV_VIEWER, corpo)).toBe(0);
    expect(countAs(DONO, corpo)).toBe(0);
  });

  it("gerente e admin leem, e admin de outra empresa não", () => {
    expect(countAs(GOV_MANAGER, corpo)).toBe(1);
    expect(countAs(GOV_ADMIN, corpo)).toBe(1);
    expect(countAs(ADMIN_OUTRA, corpo)).toBe(0);
  });
});

describe("o hash da lista de exclusão é do servidor", () => {
  it("nenhum papel da sessão lê a coluna, nem por select *", () => {
    for (const quem of [GOV_VIEWER, GOV_MANAGER, GOV_ADMIN]) {
      expect(erroDe(quem, `select recipient_address_hash from public.campaign_suppressions;`)).toContain("permission denied");
      expect(erroDe(quem, `select * from public.campaign_suppressions;`)).toContain("permission denied");
    }
  });

  it("as colunas da tela seguem abertas, e a contagem também", () => {
    expect(
      countAs(GOV_MANAGER, `select count(id) from public.campaign_suppressions where address_tail = '4321' and source = 'manual' and created_at is not null and contact_id is null and reason is null and created_by is null;`),
    ).toBe(1);
    expect(countAs(GOV_VIEWER, `select count(*) from public.campaign_suppressions where id = '${EXCLUSAO}';`)).toBe(1);
    expect(countAs(ADMIN_OUTRA, `select count(*) from public.campaign_suppressions where id = '${EXCLUSAO}';`)).toBe(0);
  });

  it("o servidor segue lendo o hash para aplicar o veto", () => {
    expect(sql(`set role service_role; select recipient_address_hash from public.campaign_suppressions where id = '${EXCLUSAO}';`)).toContain("hash-ficticio");
  });
});

describe("proposta segue o negócio", () => {
  const propostas = `select count(*) from public.crm_proposals where lead_id = '${NEGOCIO}';`;
  const itens = `select count(*) from public.crm_proposal_items where proposal_id = '${PROPOSTA_RASCUNHO}';`;
  const pdf = `select count(*) from storage.objects where bucket_id = 'propostas' and name = '${PDF}';`;

  it("colega de fora não lê a proposta do negócio que não enxerga", () => {
    expect(countAs(FORA, `select count(*) from public.crm_leads where id = '${NEGOCIO}';`)).toBe(0);
    expect(countAs(FORA, propostas)).toBe(0);
  });

  it("colega de fora não lê o item", () => {
    expect(countAs(FORA, itens)).toBe(0);
  });

  it("colega de fora não enxerga o PDF no bucket", () => {
    expect(countAs(FORA, pdf)).toBe(0);
  });

  it("colega de fora não edita, não decide, não cria e não mexe em item", () => {
    expect(writeCountAs(FORA, `update public.crm_proposals set titulo = 'x' where id = '${PROPOSTA_RASCUNHO}'`)).toBe(0);
    expect(
      writeCountAs(FORA, `update public.crm_proposals set status = 'aceita', decided_at = now(), decided_by_user_id = '${FORA}' where id = '${PROPOSTA_ENVIADA}'`),
    ).toBe(0);
    // A trava de empresa lê o negócio pela sessão e recusa antes de a policy falar.
    expect(
      erroDe(FORA, `insert into public.crm_proposals (organization_id, lead_id, contact_id, titulo, status)
        values ('${GOV_ORG}', '${NEGOCIO}', '${GOV_CONTACT_2}', 'x', 'rascunho');`),
    ).toContain("crm_proposal_lead_org_mismatch");
    expect(writeCountAs(FORA, `update public.crm_proposal_items set descricao = 'x' where proposal_id = '${PROPOSTA_RASCUNHO}'`)).toBe(0);
  });

  it("dono, viewer e gerente seguem lendo, com item e PDF", () => {
    for (const quem of [DONO, GOV_VIEWER, GOV_MANAGER]) {
      expect(countAs(quem, propostas)).toBe(2);
      expect(countAs(quem, itens)).toBe(1);
      expect(countAs(quem, pdf)).toBe(1);
    }
  });

  it("o dono segue editando e decidindo", () => {
    expect(writeCountAs(DONO, `update public.crm_proposals set titulo = 'Rascunho editado' where id = '${PROPOSTA_RASCUNHO}'`)).toBe(1);
    expect(writeCountAs(DONO, `update public.crm_proposal_items set descricao = 'Item editado' where proposal_id = '${PROPOSTA_RASCUNHO}'`)).toBe(1);
    expect(
      writeCountAs(DONO, `update public.crm_proposals set status = 'aceita', decided_at = now(), decided_by_user_id = '${DONO}' where id = '${PROPOSTA_ENVIADA}'`),
    ).toBe(1);
  });

  it("proposta sem negócio segue por empresa, e outra empresa não lê", () => {
    const orfa = `select count(*) from public.crm_proposals where id = '${PROPOSTA_SEM_NEGOCIO}';`;
    expect(countAs(FORA, orfa)).toBe(1);
    expect(countAs(ADMIN_OUTRA, orfa)).toBe(0);
    expect(countAs(ADMIN_OUTRA, pdf)).toBe(0);
  });
});

describe("sugestão de retomada segue o negócio", () => {
  const le = `select count(*) from public.crm_lead_reactivations where id = '${RETOMADA}';`;
  const decide = (quem: string) =>
    `update public.crm_lead_reactivations set status = 'dismissed', decided_at = now(), decided_by_user_id = '${quem}' where id = '${RETOMADA}' and status = 'pending'`;

  it("colega de fora não lê nem decide, e outra empresa também não", () => {
    expect(countAs(FORA, le)).toBe(0);
    expect(writeCountAs(FORA, decide(FORA))).toBe(0);
    expect(countAs(ADMIN_OUTRA, le)).toBe(0);
    expect(writeCountAs(ADMIN_OUTRA, decide(ADMIN_OUTRA))).toBe(0);
  });

  it("viewer lê a lista, mas não decide", () => {
    expect(countAs(GOV_VIEWER, le)).toBe(1);
    expect(writeCountAs(GOV_VIEWER, decide(GOV_VIEWER))).toBe(0);
  });

  it("a sessão não cria nem apaga, e o dono decide", () => {
    expect(
      erroDe(DONO, `insert into public.crm_lead_reactivations (lead_id, organization_id, expires_at) values ('${NEGOCIO}', '${GOV_ORG}', now() + interval '1 day');`),
    ).toContain("permission denied");
    expect(erroDe(GOV_ADMIN, `delete from public.crm_lead_reactivations where id = '${RETOMADA}';`)).toContain("permission denied");
    expect(writeCountAs(DONO, decide(DONO))).toBe(1);
  });
});

describe("a regra chega a quem atualiza", () => {
  it("nenhuma das tabelas do lote ficou sem a restritiva de segundo fator", () => {
    const tabelas = [
      "agent_cases",
      "agent_case_events",
      "agent_inbox_items",
      "lead_checkpoints",
      "contact_field_proposals",
      "voice_calls",
      "automation_rules",
      "webhook_events_log",
      "campaign_suppressions",
      "crm_proposals",
      "crm_proposal_items",
      "crm_lead_reactivations",
    ];
    const lista = tabelas.map((t) => `'${t}'`).join(",");
    const comPolicy = () =>
      sql(`select tablename from pg_policies where tablename in (${lista}) and policyname = 'mfa_provada' and permissive = 'RESTRICTIVE' order by 1;`).split("\n");
    expect(comPolicy()).toEqual([...tabelas].sort());
    // A varredura roda de novo a cada módulo instalado, e não pode perder a tabela
    // cujo privilégio de leitura é por coluna.
    sql(`select public.fn_aplicar_mfa_provada();`);
    expect(comPolicy()).toEqual([...tabelas].sort());
  });

  it("quem tem fator e só passou a senha não lê a lista de exclusão, mesmo com leitura por coluna", () => {
    const COM_FATOR = id("0001", 3);
    sql(`
      insert into auth.users (id, email) values ('${COM_FATOR}', 'lote1-fator@invariant.test') on conflict do nothing;
      insert into auth.mfa_factors (id, user_id, status) values ('${id("0001", 4)}', '${COM_FATOR}', 'verified') on conflict do nothing;
      insert into public.user_organizations (user_id, organization_id, role, accepted_at)
        values ('${COM_FATOR}', '${GOV_ORG}', 'admin', now()) on conflict do nothing;
    `);
    const conta = (aal: string) =>
      sql(`
        set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${COM_FATOR}","aal":"${aal}","session_id":"${id("0001", 5)}"}', false);
        select count(*) from public.campaign_suppressions where id = '${EXCLUSAO}';
      `).split("\n").at(-1);
    expect(conta("aal1")).toBe("0");
    expect(conta("aal2")).toBe("1");
  });
});
