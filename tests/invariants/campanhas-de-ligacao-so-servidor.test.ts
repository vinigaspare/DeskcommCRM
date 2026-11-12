import { describe, expect, it } from "vitest";

import { countAs, GOV_AGENT_A, sql } from "./gov-helpers";

/**
 * As campanhas de ligação da IA (Nautilus 6.6, migration 9963) são EXCLUSIVAS DO
 * SERVIDOR: a tela lê e escreve pelas rotas de `/api/v1/ligacao-ia/campanhas`,
 * que filtram a organização ativa à mão, e a rodada do cron usa o
 * `service_role`. Mesmo molde de `automation-claims-so-servidor.test.ts`: elas
 * não entram em TABLES porque o `agent` da org não tem SELECT, e o controle
 * positivo de lá falharia por acerto.
 *
 * A linha de telefone de cada pessoa (`voice_user_lines`, migration 9968, Fase 2
 * da paridade com a 3C) segue o mesmo molde, com mais razão: guarda o token da
 * API4COM cifrado, que liga em nome da pessoa.
 *
 * A prova: RLS de pé, nenhuma policy, nenhum papel de navegador com privilégio
 * (nem da própria organização), e o `service_role` com o que a rodada precisa.
 */
const TABELAS = ["voice_call_campaigns", "voice_call_campaign_contacts", "voice_user_lines"] as const;

describe.each(TABELAS)("%s: só o servidor passa", (tabela) => {
  const nome = `public.${tabela}`;

  it("RLS ligada e nenhuma policy", () => {
    expect(sql(`select relrowsecurity from pg_class where oid = '${nome}'::regclass`)).toBe("t");
    expect(sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = '${tabela}'`)).toBe("0");
  });

  it("anon e authenticated sem privilégio nenhum; service_role lê e escreve", () => {
    for (const priv of ["select", "insert", "update", "delete"]) {
      expect(
        sql(`select bool_and(not has_table_privilege(r, '${nome}', '${priv}')) from unnest(array['anon','authenticated']) r`),
      ).toBe("t");
      expect(sql(`select has_table_privilege('service_role', '${nome}', '${priv}')`)).toBe("t");
    }
  });

  it("authenticated com JWT da própria org também é recusado", () => {
    expect(() =>
      countAs(GOV_AGENT_A, `select count(*) from ${nome} where organization_id = 'cccccccc-0000-4000-8000-000000000001';`),
    ).toThrow();
  });
});
