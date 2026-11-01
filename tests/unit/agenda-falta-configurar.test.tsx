/**
 * Passo 1.2 do pós-virada: falta de configuração na Agenda não é erro.
 *
 * Numa empresa nova o responsável ainda não publicou a jornada (linha ausente
 * em `attendant_availability`) ou o tipo não tem responsável. A rota respondia
 * 422, o hook mostrava toast vermelho e a grade travava com "Não consegui
 * carregar os horários". Agora a rota responde 200 com `falta_configurar`, e a
 * grade mostra o caminho para configurar.
 *
 * Também ficam aqui as duas peças de celular do mesmo passo: a faixa do Google
 * numa linha só e o vazio de "Próximos" no lugar do cartão repetido.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { ptBR } from "date-fns/locale";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AgendaInterativa } from "@/components/agenda/AgendaInterativa";
import { HistoricoDaAgenda } from "@/components/agenda/HistoricoDaAgenda";
import { CartaoDaConexaoGoogle } from "@/app/app/agenda/_components/CartaoDaConexaoGoogle";
import type * as Consulta from "@/lib/agenda/consulta";
import { lerJornadaDoBanco } from "@/lib/agenda/jornada";
import { ProvedorDaInterfaceNova } from "@/lib/nautilus/contexto-da-interface-nova";

const h = vi.hoisted(() => ({
  resposta: null as Record<string, unknown> | null,
  consulta: null as Record<string, unknown> | null,
}));

vi.mock("@/hooks/agenda/useHorariosLivres", () => ({
  useHorariosLivres: () => ({ data: h.resposta, isError: false, isLoading: false }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useLocaleDeData: () => ptBR }));
vi.mock("@/hooks/agenda/useRemarcarAgendamento", () => ({
  useRemarcarAgendamento: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { idioma: "pt-BR" },
    org: { orgId: "org-1" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/agenda/consulta", async (original) => ({
  ...(await original<typeof Consulta>()),
  horariosLivresDaOrg: async () => h.consulta,
}));

afterEach(cleanup);

function montarGrade() {
  return render(
    <AgendaInterativa
      visao="dia"
      ancora={new Date(2026, 10, 2, 12)}
      agora={new Date("2026-11-02T10:00:00Z")}
      fuso="America/Sao_Paulo"
      pessoas={[]}
      agendamentos={[]}
      recorte={{ de: "2026-11-02T03:00:00.000Z", ate: "2026-11-03T03:00:00.000Z" }}
      tipo={{ id: "t1", duracaoMin: 30 }}
      tipos={[{ id: "t1", nome: "Consulta", duracaoMin: 30 }]}
      onEscolherTipo={vi.fn()}
      onMarcarEm={vi.fn()}
    />,
  );
}

const SEM_HORARIOS = {
  slots: [],
  fuso_da_regra: "America/Sao_Paulo",
  publicou_horarios: false,
  fuso_suposto: true,
};

describe("a jornada que nunca foi configurada tem nome próprio", () => {
  it("linha ausente é 'não configurada', schedule quebrado não", () => {
    const ausente = lerJornadaDoBanco(null);
    expect(ausente.ok).toBe(false);
    expect(!ausente.ok && ausente.naoConfigurada).toBe(true);
    const quebrada = lerJornadaDoBanco({ timezone: "Lugar/Nenhum", windows: [] });
    expect(!quebrada.ok && quebrada.naoConfigurada).toBeFalsy();
  });
});

describe("rota de horários livres", () => {
  async function pedir() {
    const { GET } = await import("@/app/api/v1/agenda/horarios-livres/route");
    const qs = new URLSearchParams({
      event_type_id: "8ee897da-fd17-4db0-b836-0855e17c568c",
      de: "2026-11-02T03:00:00.000Z",
      ate: "2026-11-09T03:00:00.000Z",
    });
    return GET(new Request(`http://local/api/v1/agenda/horarios-livres?${qs}`) as never);
  }

  it("jornada nunca configurada responde 200 com falta_configurar, não 422", async () => {
    h.consulta = {
      ok: false,
      codigo: "jornada_mal_configurada",
      motivoParaOperador: "A disponibilidade deste responsável ainda não foi configurada.",
      motivoParaCliente: "x",
      faltaConfigurar: "jornada",
    };
    const r = await pedir();
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { data: Record<string, unknown> };
    expect(corpo.data).toMatchObject({ slots: [], publicou_horarios: false, falta_configurar: "jornada" });
  });

  it("tipo sem responsável também é falta de configuração", async () => {
    h.consulta = {
      ok: false,
      codigo: "sem_responsavel",
      motivoParaOperador: "x",
      motivoParaCliente: "x",
      faltaConfigurar: "responsavel",
    };
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(((await r.json()) as { data: Record<string, unknown> }).data.falta_configurar).toBe("responsavel");
  });

  it("jornada mal configurada continua recusa (422): ali é erro de verdade", async () => {
    h.consulta = {
      ok: false,
      codigo: "jornada_mal_configurada",
      motivoParaOperador: "A disponibilidade deste responsável está mal configurada: fuso",
      motivoParaCliente: "x",
    };
    expect((await pedir()).status).toBe(422);
  });
});

describe("a grade mostra o caminho para configurar", () => {
  it("sem jornada: botão para Equipe, Atendimento, sem aviso de erro", () => {
    h.resposta = { ...SEM_HORARIOS, falta_configurar: "jornada" };
    montarGrade();
    const bloco = screen.getByTestId("configurar-agenda");
    expect(bloco.textContent).toContain("Os horários de atendimento ainda não foram configurados.");
    expect(screen.getByRole("link", { name: "Configurar horários" }).getAttribute("href")).toBe(
      "/app/team?aba=atendimento",
    );
    expect(screen.queryByText("Não consegui carregar os horários.")).toBeNull();
  });

  it("sem responsável: botão para os tipos de agendamento", () => {
    h.resposta = { ...SEM_HORARIOS, falta_configurar: "responsavel" };
    montarGrade();
    expect(screen.getByRole("link", { name: "Escolher responsável" }).getAttribute("href")).toBe(
      "/app/settings/tenant/agenda",
    );
  });
});

describe("celular: faixa do Google numa linha e vazio uma vez só", () => {
  it("instalação sem Google: uma linha, detalhes recolhidos, sem nome de variável", () => {
    render(
      <ProvedorDaInterfaceNova ligada>
        <CartaoDaConexaoGoogle
          configurado={false}
          falta={["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET"]}
        />
      </ProvedorDaInterfaceNova>,
    );
    const faixa = screen.getByTestId("google-nao-configurado");
    expect(faixa.tagName).toBe("DETAILS");
    expect(faixa.hasAttribute("open")).toBe(false);
    expect(faixa.textContent).not.toContain("GOOGLE_CALENDAR_CLIENT_ID");
  });

  it("Google disponível e sem conta: uma linha com o botão de conectar", () => {
    render(
      <ProvedorDaInterfaceNova ligada>
        <CartaoDaConexaoGoogle configurado falta={[]} contaConectada={null} />
      </ProvedorDaInterfaceNova>,
    );
    expect(screen.getByTestId("conectar-google").textContent).toBe("Conectar Google");
    expect(screen.getByText("Agenda do Google")).toBeTruthy();
  });

  it("Próximos vazio mostra o vazio da agenda no lugar da frase curta", () => {
    render(
      <HistoricoDaAgenda
        agendamentos={[]}
        pessoas={[]}
        agora={new Date("2026-11-02T10:00:00Z")}
        fuso="America/Sao_Paulo"
        vazioDosProximos={<p>Sua agenda está livre esta semana</p>}
      />,
    );
    expect(screen.getByText("Sua agenda está livre esta semana")).toBeTruthy();
    expect(screen.queryByText("Nada marcado daqui para a frente.")).toBeNull();
  });
});
