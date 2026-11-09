-- manifest: Teto de turnos de IA por contato: 60 em 24 horas por padrão, ajustável pela empresa em Uso de IA › Orçamento (ai_budgets.max_ai_turns_per_contact_day). Índice por contato no traço do turno para a contagem, e o motivo `limite_de_turnos` na passagem para a equipe quando o teto estoura. Idempotente; só acrescenta.
-- ---- teto de turnos de IA por contato (migration 9953) ----
--
-- 1. O knob da empresa. Nasce 60 pelo DEFAULT (decisão do dono do produto);
--    a empresa sem linha em `ai_budgets` recebe o mesmo 60 do código
--    (`LIMITE_PADRAO_DE_TURNOS_POR_CONTATO_POR_DIA`). Escrito só por
--    PATCH /api/v1/ai/budget (admin, auditado).
alter table public.ai_budgets
  add column if not exists max_ai_turns_per_contact_day integer not null default 60;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'ai_budgets_max_ai_turns_per_contact_day_check'
       and conrelid = 'public.ai_budgets'::regclass
  ) then
    alter table public.ai_budgets
      add constraint ai_budgets_max_ai_turns_per_contact_day_check
      check (max_ai_turns_per_contact_day between 1 and 10000);
  end if;
end $$;

comment on column public.ai_budgets.max_ai_turns_per_contact_day is
  'Quantos turnos de IA um mesmo contato pode gerar nas últimas 24 horas. Ao bater, o turno não roda e a conversa vai para a equipe (lib/agent-engine/agent/limite-de-turnos.ts). Padrão 60.';

-- 2. A contagem por contato em cada turno. Sem este índice ela varreria o
--    traço da organização inteira a cada mensagem.
create index if not exists agent_turn_traces_contato_created_idx
  on public.agent_turn_traces (organization_id, contact_id, created_at desc)
  where job_id is not null;

-- 3. O motivo da passagem. O cliente não pediu uma pessoa: o contato chegou ao
--    teto. Par de `MOTIVOS_DA_PASSAGEM`/`FRASE_DO_MOTIVO` em
--    `lib/escalacao/passagem.ts`. No `baseline.sql` o valor entra no bloco
--    único da constraint (e no CHECK inline do `create table`), como na 0693.
alter table public.passagens_de_atendimento
  drop constraint if exists passagens_de_atendimento_motivo_codigo_check;
alter table public.passagens_de_atendimento
  add constraint passagens_de_atendimento_motivo_codigo_check
  check (motivo_codigo in (
    'requested_human','suspected_optout','orcamento_de_ia','low_sentiment',
    'low_confidence','critical_stage','legal_mention','refund_mention',
    'caso_escalado','verificacao_manual','limite_de_turnos'));

notify pgrst, 'reload schema';
-- ---- fim: teto de turnos de IA por contato (migration 9953) ----
