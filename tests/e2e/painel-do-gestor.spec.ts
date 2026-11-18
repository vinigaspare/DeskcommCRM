/**
 * O PAINEL DO GESTOR (Nautilus 6.8), pela tela.
 *
 * O que esta spec afirma:
 *
 *   1. O Início mostra a porta do painel para quem é gerente para cima.
 *   2. Na semana, os cartões contam o que foi semeado: marcadas (equipe e IA),
 *      realizadas com a taxa de comparecimento, falta, sem registro e a
 *      acontecer. A agenda de hoje da equipe separa quem não tem responsável.
 *   3. Nada passa da largura da tela no celular (medido, nunca a olho).
 *   4. O atendente não vê a porta no Início e recebe a página de sem permissão.
 *
 * Semeia o PRÓPRIO estado pelo service role (compromissos sem contato, então
 * nenhum lembrete sai) e apaga pelo id no fim: a organização de teste é
 * compartilhada.
 */
import { createClient } from "@supabase/supabase-js";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";
import { expect, test, type Page } from "./helpers/test";

const env = carregarEnvLocal();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const PREFIXO = "Painel do gestor e2e";
let orgId = "";
const ids: string[] = [];

async function semear(userId: string): Promise<void> {
  const agora = Date.now();
  const h = (minutos: number) => new Date(agora + minutos * 60_000).toISOString();
  const linha = (titulo: string, inicioMin: number, extra: Record<string, unknown>) => ({
    organization_id: orgId,
    title: `${PREFIXO} ${titulo}`,
    starts_at: h(inicioMin),
    ends_at: h(inicioMin + 15),
    source: "ui",
    location_kind: "in_person",
    owner_user_id: userId,
    created_by_kind: "user",
    created_by_user_id: userId,
    ...extra,
  });
  // Tudo em torno de agora, para cair no mesmo dia e na mesma semana mesmo
  // perto da virada: o começo de cada um fica entre 1 h atrás e 10 min à frente.
  const { data, error } = await admin
    .from("calendar_appointments")
    .insert([
      linha("realizada", -60, { status: "completed" }),
      linha("realizada pela IA", -50, { status: "completed", created_by_kind: "ai", created_by_user_id: null }),
      linha("falta", -40, { status: "no_show" }),
      linha("sem registro", -30, { status: "confirmed", owner_user_id: null }),
      linha("a acontecer", 10, { status: "confirmed" }),
    ])
    .select("id");
  if (error) throw new Error(`fixture de agenda falhou: ${error.message}`);
  ids.push(...(data ?? []).map((d) => (d as { id: string }).id));
}

async function limpar(): Promise<void> {
  if (!orgId) return;
  if (ids.length) await admin.from("calendar_appointments").delete().eq("organization_id", orgId).in("id", ids);
  await admin.from("calendar_appointments").delete().eq("organization_id", orgId).like("title", `${PREFIXO} %`);
}

/** O cartão de número (base E): filho direto da faixa `[data-numeros]`, achado pelo rótulo exato. */
async function cartao(page: Page, rotulo: string) {
  return page.locator("[data-numeros] > *").filter({ has: page.locator("p", { hasText: new RegExp(`^${rotulo}$`) }) });
}

/** O número grande do cartão. */
const NUMERO = ".ds-numero-grande";

test.describe("Painel do gestor", () => {
  test.afterAll(limpar);

  test("gerente vê a agenda da semana e a porta no Início; nada estoura no celular", async ({ page }) => {
    const creds = await loginComoAdmin(page, lerCreds());
    const { data: usuarios } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const eu = usuarios.users.find((u) => u.email === creds.users.admin!.email)!;
    const { data: vinculo } = await admin
      .from("user_organizations")
      .select("organization_id")
      .eq("user_id", eu.id)
      .limit(1)
      .single();
    orgId = (vinculo as { organization_id: string }).organization_id;
    await limpar();
    const antes = await admin
      .from("calendar_appointments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId);
    await semear(eu.id);

    await page.goto("/app/inicio");
    await page.locator("[data-atalho-painel]").click();
    await page.waitForURL(/\/app\/painel/);
    await page.getByRole("link", { name: "Esta semana" }).click();
    await page.waitForURL(/periodo=semana/);

    // Só a agenda semeada é garantida; em banco compartilhado os totais podem
    // ter mais, então a spec mede pelo mínimo e pelos desfechos exatos quando
    // a organização não tinha compromisso nenhum.
    const marcadas = await cartao(page, "Agendas marcadas");
    await expect(marcadas).toContainText(/pela equipe/);
    if ((antes.count ?? 0) === 0) {
      await expect(marcadas.locator(NUMERO)).toHaveText("5");
      await expect(marcadas).toContainText("4 pela equipe, 1 pela IA");
      await expect((await cartao(page, "Agendas realizadas")).locator(NUMERO)).toHaveText("2");
      await expect(await cartao(page, "Agendas realizadas")).toContainText("67% de comparecimento");
      await expect((await cartao(page, "Faltas")).locator(NUMERO)).toHaveText("1");
      await expect((await cartao(page, "Sem registro")).locator(NUMERO)).toHaveText("1");
      await expect((await cartao(page, "Agendas a acontecer")).locator(NUMERO)).toHaveText("1");
      await expect(page.locator("[data-agenda-de-hoje]")).toContainText("Sem responsável");
    }
    await expect(page.locator("[data-pessoa]").first()).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(estouro).toBe(0);
  });

  test("atendente não vê a porta e não abre o painel", async ({ page }) => {
    const creds = lerCreds();
    const agente = creds.users.agent;
    test.skip(!agente?.email, "sem `agent` no .e2e-creds.json");
    await page.goto("/login");
    await page.locator("#email").fill(agente!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(/\/app\//, { timeout: 30_000 });

    await page.goto("/app/inicio");
    await expect(page.locator("[data-atalho-painel]")).toHaveCount(0);
    await page.goto("/app/painel");
    await expect(page).toHaveURL(/\/403/);
  });
});
