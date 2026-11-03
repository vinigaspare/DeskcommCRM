-- manifest: Nautilus (6.8 do pós-virada, Painel do gestor): a meta de agendas por dia útil. `crm_metas` passa a aceitar o indicador `agendas_por_dia_util` ao lado de `vendas_ganhas`, e o painel compara as agendas marcadas no período com essa meta vezes os dias úteis (segunda a sexta). A meta é gravada no mês em que foi definida e vale até ser trocada. Só alarga o CHECK do indicador: nenhuma linha existente é tocada. Idempotente.

alter table public.crm_metas drop constraint if exists crm_metas_indicador_conhecido;
alter table public.crm_metas add constraint crm_metas_indicador_conhecido
  check (indicador in ('vendas_ganhas', 'agendas_por_dia_util'));

comment on column public.crm_metas.indicador is
  '`vendas_ganhas`: vendas ganhas no mês. `agendas_por_dia_util` (Nautilus 6.8): agendas marcadas por dia útil, válida do mês gravado em diante até ser trocada.';

notify pgrst, 'reload schema';
