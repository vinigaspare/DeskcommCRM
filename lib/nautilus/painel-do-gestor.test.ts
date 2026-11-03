import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { NAV_CATALOG } from "@/lib/navigation/catalogo";
import { DICIONARIO } from "@/lib/i18n/dicionario";
import {
  contaComoMarcada,
  diasUteisAteHoje,
  escolherFunil,
  janelaDoPeriodo,
  lerPeriodo,
  metaDeAgendas,
  montarEquipe,
  resumirAgenda,
  situacaoDoCompromisso,
  somarVendas,
  type CompromissoCru,
} from "./painel-do-gestor";

const FUSO = "America/Sao_Paulo";
// Quarta-feira, 04/11/2026, 15:00 em São Paulo (18:00 UTC).
const AGORA = new Date("2026-11-04T18:00:00Z");

function compromisso(p: Partial<CompromissoCru>): CompromissoCru {
  return {
    id: Math.random().toString(36).slice(2),
    status: "confirmed",
    starts_at: "2026-11-04T19:00:00Z",
    ends_at: "2026-11-04T20:00:00Z",
    created_at: "2026-11-04T12:00:00Z",
    created_by_kind: "user",
    created_by_user_id: "ana",
    owner_user_id: "bruno",
    source: "ui",
    rescheduled_from_id: null,
    ...p,
  };
}

describe("janela do período, no fuso da empresa", () => {
  it("hoje vai da meia-noite local até agora, e a agenda até o fim do dia", () => {
    const j = janelaDoPeriodo("hoje", AGORA, FUSO);
    expect(j.de.toISOString()).toBe("2026-11-04T03:00:00.000Z");
    expect(j.ate).toBe(AGORA);
    expect(j.ateAgenda.toISOString()).toBe("2026-11-05T03:00:00.000Z");
  });

  it("a semana começa na segunda e a agenda dela vai até domingo", () => {
    const j = janelaDoPeriodo("semana", AGORA, FUSO);
    expect(j.de.toISOString()).toBe("2026-11-02T03:00:00.000Z");
    expect(j.ateAgenda.toISOString()).toBe("2026-11-09T03:00:00.000Z");
  });

  it("no domingo, a semana ainda é a que começou na segunda anterior", () => {
    const domingo = new Date("2026-11-08T15:00:00Z");
    expect(janelaDoPeriodo("semana", domingo, FUSO).de.toISOString()).toBe("2026-11-02T03:00:00.000Z");
  });

  it("na segunda logo depois da meia-noite local, a semana é a nova (o dia UTC ainda seria domingo)", () => {
    const segunda = new Date("2026-11-09T03:30:00Z"); // 00:30 de segunda em São Paulo
    expect(janelaDoPeriodo("semana", segunda, FUSO).de.toISOString()).toBe("2026-11-09T03:00:00.000Z");
  });

  it("30 dias olha os últimos 30 para trás e a agenda dos próximos 30", () => {
    const j = janelaDoPeriodo("30dias", AGORA, FUSO);
    expect(AGORA.getTime() - j.de.getTime()).toBe(30 * 86_400_000);
    expect(j.ateAgenda.getTime() - AGORA.getTime()).toBe(30 * 86_400_000);
  });

  it("período desconhecido na URL vira hoje", () => {
    expect(lerPeriodo("semana")).toBe("semana");
    expect(lerPeriodo("ano")).toBe("hoje");
    expect(lerPeriodo(undefined)).toBe("hoje");
  });
});

describe("meta de agendas por dia útil", () => {
  it("multiplica pelos dias úteis que já começaram, hoje incluído", () => {
    expect(diasUteisAteHoje("hoje", AGORA, FUSO)).toBe(1);
    expect(diasUteisAteHoje("semana", AGORA, FUSO)).toBe(3); // segunda a quarta
    expect(diasUteisAteHoje("30dias", AGORA, FUSO)).toBe(22); // 06/10 a 04/11
  });

  it("sábado não tem meta no dia, e a semana para em cinco", () => {
    const sabado = new Date("2026-11-07T15:00:00Z");
    expect(diasUteisAteHoje("hoje", sabado, FUSO)).toBe(0);
    expect(diasUteisAteHoje("semana", sabado, FUSO)).toBe(5);
  });

  it("o dia útil é o do fuso da empresa, não o do servidor", () => {
    // Sábado 00:30 em UTC ainda é sexta 21:30 em São Paulo.
    expect(diasUteisAteHoje("hoje", new Date("2026-11-07T00:30:00Z"), FUSO)).toBe(1);
  });

  it("o alvo é a meta vezes os dias úteis; sem meta, fica em branco", () => {
    expect(metaDeAgendas(40, 3)).toEqual({ porDia: 40, diasUteis: 3, alvo: 120 });
    expect(metaDeAgendas(null, 3).alvo).toBeNull();
    expect(metaDeAgendas(40, 0).alvo).toBe(0);
  });
});

describe("situação de cada compromisso", () => {
  it("realizado, falta, sem registro e a acontecer; cancelado não conta", () => {
    expect(situacaoDoCompromisso({ status: "completed", ends_at: "2026-11-04T10:00:00Z" }, AGORA)).toBe("realizadas");
    expect(situacaoDoCompromisso({ status: "no_show", ends_at: "2026-11-04T10:00:00Z" }, AGORA)).toBe("faltas");
    expect(situacaoDoCompromisso({ status: "confirmed", ends_at: "2026-11-04T17:00:00Z" }, AGORA)).toBe("semRegistro");
    expect(situacaoDoCompromisso({ status: "pending", ends_at: "2026-11-04T18:30:00Z" }, AGORA)).toBe("aAcontecer");
    expect(situacaoDoCompromisso({ status: "cancelled", ends_at: "2026-11-04T10:00:00Z" }, AGORA)).toBeNull();
  });
});

describe("agendas marcadas", () => {
  const j = janelaDoPeriodo("hoje", AGORA, FUSO);

  it("conta o que nasceu no período, e não o espelho do Google nem a remarcação automática", () => {
    expect(contaComoMarcada(compromisso({}), j.de, j.ate)).toBe(true);
    expect(contaComoMarcada(compromisso({ created_at: "2026-11-03T12:00:00Z" }), j.de, j.ate)).toBe(false);
    expect(contaComoMarcada(compromisso({ source: "google_sync", created_by_kind: "sync" }), j.de, j.ate)).toBe(false);
    expect(contaComoMarcada(compromisso({ rescheduled_from_id: "x" }), j.de, j.ate)).toBe(false);
  });

  it("separa equipe, IA e cliente, e credita a agenda a quem marcou", () => {
    const r = resumirAgenda(
      [
        compromisso({ created_by_user_id: "ana" }),
        compromisso({ created_by_user_id: "ana", status: "cancelled" }),
        compromisso({ created_by_kind: "ai", created_by_user_id: null }),
        compromisso({ created_by_kind: "contact", created_by_user_id: null, source: "public_page" }),
      ],
      j,
      AGORA,
    );
    expect(r.marcadas).toEqual({ total: 4, equipe: 2, ia: 1, cliente: 1 });
    expect(r.marcadasPor.get("ana")).toBe(2);
  });

  it("o desfecho é da agenda do período, por responsável, e o comparecimento ignora o que não tem registro", () => {
    const r = resumirAgenda(
      [
        compromisso({ status: "completed", starts_at: "2026-11-04T12:00:00Z", ends_at: "2026-11-04T13:00:00Z" }),
        compromisso({ status: "completed", starts_at: "2026-11-04T13:00:00Z", ends_at: "2026-11-04T14:00:00Z" }),
        compromisso({ status: "completed", starts_at: "2026-11-04T13:00:00Z", ends_at: "2026-11-04T14:00:00Z", owner_user_id: "carla" }),
        compromisso({ status: "no_show", starts_at: "2026-11-04T14:00:00Z", ends_at: "2026-11-04T15:00:00Z" }),
        compromisso({ status: "confirmed", starts_at: "2026-11-04T15:00:00Z", ends_at: "2026-11-04T16:00:00Z" }),
        compromisso({ status: "confirmed" }),
        // Amanhã: fora da agenda de hoje.
        compromisso({ starts_at: "2026-11-05T13:00:00Z", ends_at: "2026-11-05T14:00:00Z" }),
      ],
      j,
      AGORA,
    );
    expect([r.realizadas, r.faltas, r.semRegistro, r.aAcontecer]).toEqual([3, 1, 1, 1]);
    expect(r.comparecimento).toBe(0.75);
    expect(r.porResponsavel.get("bruno")).toEqual({ realizadas: 2, faltas: 1, semRegistro: 1, aAcontecer: 1 });
    expect(r.porResponsavel.get("carla")).toEqual({ realizadas: 1, faltas: 0, semRegistro: 0, aAcontecer: 0 });
  });

  it("sem nenhum desfecho registrado, o comparecimento fica em branco, nunca zero", () => {
    expect(resumirAgenda([compromisso({})], j, AGORA).comparecimento).toBeNull();
  });
});

describe("funil escolhido", () => {
  const funis = [
    { id: "a", is_default: false },
    { id: "b", is_default: true },
  ];
  it("vale o da URL quando existe; senão o padrão; senão o primeiro", () => {
    expect(escolherFunil(funis, "a")).toBe("a");
    expect(escolherFunil(funis, "de-outra-empresa")).toBe("b");
    expect(escolherFunil([{ id: "c", is_default: false }], undefined)).toBe("c");
    expect(escolherFunil([], undefined)).toBeNull();
  });
});

describe("resultado por pessoa", () => {
  const j = janelaDoPeriodo("hoje", AGORA, FUSO);
  const agenda = resumirAgenda(
    [
      compromisso({ created_by_user_id: "ana", owner_user_id: "bruno", status: "completed", starts_at: "2026-11-04T12:00:00Z", ends_at: "2026-11-04T13:00:00Z" }),
      compromisso({ created_by_kind: "ai", created_by_user_id: null, owner_user_id: "bruno", status: "no_show", starts_at: "2026-11-04T13:00:00Z", ends_at: "2026-11-04T14:00:00Z" }),
    ],
    j,
    AGORA,
  );
  const vendas = [
    { owner_user_id: "bruno", owner_agent_id: null, owner_kind: "user", value_cents: 150000, currency: "BRL" },
    { owner_user_id: null, owner_agent_id: "agente", owner_kind: "ai", value_cents: 50000, currency: "BRL" },
  ];

  it("quem marcou, quem atendeu, resposta e venda; quem ficou parado aparece zerado; a IA tem linha própria", () => {
    const linhas = montarEquipe({
      membros: [
        { userId: "ana", nome: "Ana" },
        { userId: "bruno", nome: "Bruno" },
        { userId: "carla", nome: "Carla" },
      ],
      agenda,
      atendentes: [
        { user_id: "bruno", won: 1, lost: 2, conversations_handled: 7, median_first_response_seconds: 90 },
      ],
      vendas,
      moeda: "BRL",
      nomeDaIa: "IA",
    });
    expect(linhas.map((l) => l.nome)).toEqual(["Bruno", "Ana", "Carla", "IA"]);
    const bruno = linhas[0]!;
    expect(bruno).toMatchObject({ ganhos: 1, perdidos: 2, conversas: 7, primeiraRespostaMediana: 90, valorGanhoCentavos: 150000, marcou: 0 });
    expect(bruno.agenda).toMatchObject({ realizadas: 1, faltas: 1 });
    expect(linhas[1]).toMatchObject({ nome: "Ana", marcou: 1, ganhos: 0, perdidos: 0, conversas: 0 });
    expect(linhas[2]).toMatchObject({ nome: "Carla", marcou: 0, ganhos: 0 });
    expect(linhas[3]).toMatchObject({ userId: null, marcou: 1, ganhos: 1, valorGanhoCentavos: 50000, perdidos: null });
  });

  it("sem a conta de atendente, conversas e perdidos ficam em branco, nunca zero", () => {
    const [linha] = montarEquipe({ membros: [{ userId: "ana", nome: "Ana" }], agenda, atendentes: null, vendas: [], moeda: "BRL", nomeDaIa: "IA" });
    expect(linha).toMatchObject({ conversas: null, perdidos: null });
  });

  it("o valor das vendas é somado por moeda", () => {
    const r = somarVendas(
      [...vendas, { owner_user_id: "ana", owner_agent_id: null, owner_kind: "user", value_cents: 1000, currency: "USD" }, { owner_user_id: "ana", owner_agent_id: null, owner_kind: "user", value_cents: null, currency: null }],
      "BRL",
    );
    expect(r.total).toBe(4);
    expect(Object.fromEntries(r.valorPorMoeda)).toEqual({ BRL: 200000, USD: 1000 });
  });
});

describe("a tela e as portas", () => {
  it("está no catálogo, em Análise, para gerente para cima, fora do menu lateral", () => {
    const destino = NAV_CATALOG.find((d) => d.href === "/app/painel");
    expect(destino).toMatchObject({ group: "analise", minRole: "manager", sidebar: false });
  });

  it("o Início só mostra o atalho para gerente para cima", () => {
    const inicio = readFileSync("app/app/inicio/page.tsx", "utf8");
    expect(inicio).toMatch(/ROLE_RANK\[org\.role\] >= ROLE_RANK\.manager && \(\s*<Link\s+href="\/app\/painel"/);
  });

  it("a página recusa quem está abaixo de gerente", () => {
    const pagina = readFileSync("app/app/painel/page.tsx", "utf8");
    expect(pagina).toContain('ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/403")');
  });

  it("toda frase da tela e do formulário da meta tem espanhol", () => {
    const pagina = ["app/app/painel/page.tsx", "app/app/settings/metas/page.tsx", "app/app/settings/metas/_form-agendas.tsx"]
      .map((a) => readFileSync(a, "utf8"))
      .join("\n");
    const frases = [...pagina.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!);
    const semEspanhol = frases.filter((f) => !(DICIONARIO as Record<string, { es?: string }>)[f]?.es);
    expect(semEspanhol).toEqual([]);
  });
});
