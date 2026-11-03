/**
 * Saúde do envio (Nautilus 5.10).
 *
 * Modos de falha vigiados: token caído sem aviso (o risco do plano: "token de
 * plataforma vencer e ninguém ver"); aviso que grita por uma recusa isolada;
 * aviso que não some quando o envio volta; dois avisos abertos para a mesma
 * empresa; a cobertura contando evento recusado; nota da Meta inventada.
 */
import { describe, expect, it } from "vitest";

import {
  problemasDaSaude,
  resumirSaude,
  sincronizarAvisoDoEnvio,
  type LinhaDoLivro,
} from "@/lib/conversoes/saude";
import { lerNotas } from "@/lib/plataformas-de-anuncio/meta/qualidade";

const AGORA = new Date("2026-11-02T12:00:00Z");
const horasAtras = (h: number) => new Date(AGORA.getTime() - h * 3_600_000).toISOString();

const linha = (extra: Partial<LinhaDoLivro>): LinhaDoLivro => ({
  platform: "meta_ads",
  status: "sent",
  reason: null,
  detail: null,
  attempted_at: horasAtras(1),
  match_keys: ["ph"],
  ...extra,
});

describe("o resumo da tela", () => {
  it("conta por plataforma, junta os motivos e mede a cobertura só nos aceitos", () => {
    const [meta, google, tiktok] = resumirSaude([
      linha({ match_keys: ["ph", "em", "fbc"] }),
      linha({ match_keys: ["ph"] }),
      linha({ status: "error", detail: "Invalid parameter", match_keys: null }),
      linha({ status: "error", detail: "Invalid parameter", match_keys: null }),
      linha({ status: "skipped", reason: "sem_valor" }),
      linha({ platform: "google_ads", attempted_at: horasAtras(30) }),
    ]);
    expect(meta).toMatchObject({ enviados: 2, recusados: 2, pendentes: 1 });
    expect(meta!.motivos).toEqual([{ texto: "Invalid parameter", vezes: 2 }]);
    expect(meta!.cobertura).toMatchObject({ telefone: 100, email: 50, clique: 50, navegador: 0 });
    expect(google).toMatchObject({ enviados: 1, ultimoSucesso: horasAtras(30) });
    expect(tiktok).toMatchObject({ enviados: 0, ultimoSucesso: null });
    expect(tiktok!.cobertura.telefone).toBeNull();
  });
});

describe("o que vira aviso no sino", () => {
  it("token caído vira aviso de autorização", () => {
    const p = problemasDaSaude(
      [linha({ status: "error", detail: "Error validating access token: Session has expired (190)" })],
      AGORA,
    );
    expect(p).toEqual([expect.objectContaining({ plataforma: "meta_ads", tipo: "autorizacao" })]);
  });

  it("token renovado depois da recusa já resolveu: sem aviso", () => {
    expect(
      problemasDaSaude(
        [
          linha({ status: "error", detail: "renovação de token falhou: invalid_grant", attempted_at: horasAtras(5), platform: "google_ads" }),
          linha({ status: "sent", attempted_at: horasAtras(1), platform: "google_ads" }),
        ],
        AGORA,
      ),
    ).toEqual([]);
  });

  it("recusa alta só com tentativas suficientes", () => {
    const recusas = (n: number) =>
      Array.from({ length: n }, () => linha({ status: "error", detail: "Invalid parameter" }));
    expect(problemasDaSaude(recusas(2), AGORA)).toEqual([]);
    expect(problemasDaSaude([...recusas(2), ...Array.from({ length: 3 }, () => linha({}))], AGORA)).toEqual([
      expect.objectContaining({ tipo: "recusa_alta" }),
    ]);
  });

  it("recusa de mais de 24 horas não conta", () => {
    expect(
      problemasDaSaude([linha({ status: "error", detail: "access token", attempted_at: horasAtras(30) })], AGORA),
    ).toEqual([]);
  });
});

describe("o aviso na Central", () => {
  function banco(aberto: { id: string; body: string } | null) {
    const escritas: Array<{ op: string; valores: Record<string, unknown> }> = [];
    const admin = {
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          limit: () => q,
          maybeSingle: async () => ({ data: aberto, error: null }),
          insert: async (valores: Record<string, unknown>) => {
            escritas.push({ op: "insert", valores });
            return { error: null };
          },
          update: (valores: Record<string, unknown>) => {
            escritas.push({ op: "update", valores });
            const u = { eq: () => u, select: async () => ({ data: [{ id: "a" }] }), then: (ok: (r: unknown) => unknown) => ok({ error: null }) };
            return u;
          },
        };
        return q;
      },
    };
    return { admin, escritas };
  }

  it("abre um aviso crítico quando a autorização caiu", async () => {
    const { admin, escritas } = banco(null);
    const r = await sincronizarAvisoDoEnvio(admin as never, "org", [
      { plataforma: "meta_ads", tipo: "autorizacao", frase: "caiu" },
    ]);
    expect(r).toBe("aberto");
    expect(escritas[0]).toMatchObject({
      op: "insert",
      valores: { kind: "conversao_alerta", severity: "critical", organization_id: "org" },
    });
  });

  it("com o envio de volta ao normal, o aviso aberto se resolve sozinho", async () => {
    const { admin, escritas } = banco({ id: "a", body: "O envio precisa de atenção" });
    expect(await sincronizarAvisoDoEnvio(admin as never, "org", [])).toBe("resolvido");
    expect(escritas[0]).toMatchObject({ op: "update", valores: { status: "resolved" } });
  });

  it("sem problema e sem aviso aberto, nada é escrito", async () => {
    const { admin, escritas } = banco(null);
    expect(await sincronizarAvisoDoEnvio(admin as never, "org", [])).toBe("sem_mudanca");
    expect(escritas).toHaveLength(0);
  });
});

describe("a nota da Meta", () => {
  it("lê a nota por evento e ignora o que não é número", () => {
    expect(
      lerNotas({
        web: [
          { event_name: "Lead", event_match_quality: { composite_score: 7.27 } },
          { event_name: "Purchase", event_match_quality: {} },
        ],
      }),
    ).toEqual([{ evento: "Lead", nota: 7.3 }]);
    expect(lerNotas(null)).toEqual([]);
  });
});
