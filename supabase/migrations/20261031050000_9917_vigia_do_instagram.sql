-- manifest: **Nautilus: o vigia do Instagram (Fase 5).** `agent_inbox_items` ganha o kind `instagram_alerta`: a rodada `cron/instagram-vigia` confere a cada 10 minutos cada conta conectada (chave de acesso viva, assinatura dos eventos, vencimento da chave, eventos parados na fila) e abre UM aviso por conta na Central de avisos, que se resolve sozinho quando a conferência volta limpa. Índice único parcial: um aviso aberto por conta. No `baseline.sql`, o valor entra no bloco único da constraint e o índice entra antes da varredura de anon. Idempotente.

alter table public.agent_inbox_items
  drop constraint if exists agent_inbox_items_kind_check;

alter table public.agent_inbox_items
  add constraint agent_inbox_items_kind_check check (kind in (
    'appointment_outcome_required',
    'appointment_recovery_review',
    'qr_rescan',
    'routing_unassigned',
    'job_dead',
    'event_dead',
    'budget_exceeded',
    'handoff',
    'promotion_review',
    'judge_unaligned',
    'followup_dead',
    'snooze_expired',
    'next_action_ambiguous',
    'risk_backlog_seeded',
    'reactivation_expired',
    'capabilities_missing',
    'message_send_stuck',
    'midia_nao_lida',
    'channel_template_review',
    'channel_number_alert',
    'promise_unfulfilled',
    'contact_proposal_expired',
    'budget_warning',
    'conhecimento_nao_indexado',
    'voice_call_missed',
    'case_stale',
    'aviso_de_caso_nao_entregue',
    'followup_sem_agente',
    'canal_mudo_sem_numero',
    'proposal_expired_notice',
    'proposal_acceptance_rate_drop',
    'proposal_promised_not_created',
    'proposta_travada',
    'proposta_pronta_para_revisao',
    'org_reativada',
    'jev_pedido_de_humano',
    'jev_parar_de_receber',
    'canal_pausado',
    'cobranca',
    'email_de_login_trocado',
    'task_due',
    'task_overdue',
    'instagram_alerta',
    'other'
  ));

create unique index if not exists agent_inbox_instagram_alerta_aberto_unico
  on public.agent_inbox_items (organization_id, kind, ref_id)
  where status = 'open' and kind = 'instagram_alerta';

notify pgrst, 'reload schema';
