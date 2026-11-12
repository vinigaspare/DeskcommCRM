/**
 * O painel do admin da plataforma não mostra em toast o conteúdo de um canal de
 * broadcast do Realtime. Nada no produto publica em `alerts-platform`, e um
 * canal de broadcast sem `private` entrega a quem assina o que qualquer cliente
 * com a chave pública publicar. Os alertas chegam pela consulta dos KPIs, que já
 * se atualiza sozinha.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");

describe("painel do admin sem broadcast público", () => {
  it("nenhum código do produto assina ou publica em alerts-platform", () => {
    let achados = "";
    try {
      achados = execFileSync(
        "git",
        ["grep", "-n", "alerts-platform", "--", "app", "hooks", "lib", "components", "workers"],
        { cwd: RAIZ, encoding: "utf8" },
      );
    } catch {
      achados = ""; // git grep sai com 1 quando não acha nada
    }
    expect(achados).toBe("");
  });

  it("o cliente do painel não abre canal de Realtime e os KPIs se atualizam sozinhos", () => {
    const cliente = readFileSync(path.join(RAIZ, "app/admin/(protected)/dashboard/_client.tsx"), "utf8");
    expect(cliente).not.toMatch(/useRealtimeChannel|useAlertsRealtime|\.channel\(/);
    const kpis = readFileSync(path.join(RAIZ, "hooks/useAdminDashboardKPIs.ts"), "utf8");
    expect(kpis).toMatch(/refetchInterval:\s*30_000/);
  });
});
