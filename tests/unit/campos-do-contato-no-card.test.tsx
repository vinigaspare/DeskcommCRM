/**
 * OS CAMPOS DO CONTATO APARECEM NO CARD DO NEGÓCIO.
 *
 * O cliente que migrou do GoHighLevel tem 80 campos do contato (UTMs,
 * publicação, formação, Quiz, observações…). Lá a oportunidade mostra os campos
 * do contato ali mesmo; aqui eles só existiam na ficha do contato, e a equipe
 * abria o card e achava que tinham sumido.
 *
 * O que este arquivo prova, sobre o componente REAL e o editor REAL:
 *
 *  1. as definições vêm do funil PADRÃO (escopo `contato`), seja qual for o
 *     funil do card — e sem campo de contato nada é desenhado;
 *  2. os preenchidos aparecem, na ordem declarada; os vazios ficam atrás de um
 *     botão que diz quantos são;
 *  3. salvar manda o `custom_fields` INTEIRO pelo PATCH do contato (o mesmo da
 *     ficha): o que a pessoa mudou por cima do gravado, com links e chaves fora
 *     do funil preservados;
 *  4. a régua do padrão (#2730) barra antes da rede, com a frase do campo;
 *  5. sem permissão (ou contato anonimizado) é só leitura: nada a salvar.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useDefaultPipeline = vi.hoisted(() => vi.fn());
const mutateAsync = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("@/hooks/auth/AuthProvider", () => ({
  useActiveOrg: () => ({ country: null, currency: null }),
  usePaisDaOrgAtiva: () => null,
}));
vi.mock("@/hooks/pipelines/useDefaultPipeline", () => ({ useDefaultPipeline }));
vi.mock("@/hooks/contacts/useUpdateContact", () => ({
  useUpdateContact: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("sonner", () => ({ toast }));

import { CamposDoContatoNoNegocio } from "@/components/kanban/CamposDoContatoNoNegocio";
import type { Contact } from "@/lib/types/contacts";

const RAIZ = process.cwd();
const fonte = (arquivo: string) => readFileSync(join(RAIZ, arquivo), "utf8");

/** O funil PADRÃO: três campos do contato e um do negócio. */
const SETTINGS_DO_PADRAO = {
  fields: [
    { key: "utm_source", label: "UTM source", type: "text", escopo: "contato" },
    { key: "formacao", label: "Formação", type: "text", escopo: "contato" },
    {
      key: "idade",
      label: "Idade",
      type: "text",
      escopo: "contato",
      padrao: "^\\d+$",
      mensagem_padrao: "Use só números.",
    },
    { key: "observacoes", label: "Observações", type: "textarea", escopo: "contato" },
    { key: "prazo", label: "Prazo do negócio", type: "date" },
  ],
};

function contato(extra: Partial<Contact> = {}): Contact {
  return {
    id: "c-1",
    name: "Ana",
    is_anonymized: false,
    updated_at: "2026-11-24T10:00:00Z",
    custom_fields: {
      observacoes: "Ligar à tarde",
      utm_source: "instagram",
      // Fora das definições: link editado na aba ao lado e chave que veio da
      // importação. Os dois têm de sobreviver ao salvar.
      link_instagram: "instagram.com/ana",
      ghl_id: "abc123",
    },
    ...extra,
  } as unknown as Contact;
}

let cliente: QueryClient;
function montar(ui: ReactNode) {
  return render(<QueryClientProvider client={cliente}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  cliente = new QueryClient();
  useDefaultPipeline.mockReturnValue({ data: { pipeline: { settings: SETTINGS_DO_PADRAO } } });
  mutateAsync.mockResolvedValue({ data: contato() });
});

afterEach(cleanup);

describe("as definições vêm do funil padrão", () => {
  it("lê do funil PADRÃO, não recebe o funil do card", () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    expect(useDefaultPipeline).toHaveBeenCalledWith(true);
    expect(screen.getByText("Campos do contato")).toBeTruthy();
    // Campo do NEGÓCIO nunca entra aqui — ele é do formulário do negócio.
    expect(screen.queryByText("Prazo do negócio")).toBeNull();
  });

  it("sem campo de contato declarado, não desenha nada", () => {
    useDefaultPipeline.mockReturnValue({
      data: {
        pipeline: { settings: { fields: [{ key: "prazo", label: "Prazo", type: "date" }] } },
      },
    });
    const { container } = montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    expect(container).toBeEmptyDOMElement();
  });

  it("enquanto o funil padrão não chega (ou falha), não desenha nada", () => {
    useDefaultPipeline.mockReturnValue({ data: undefined, isError: true });
    const { container } = montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("preenchidos à vista, vazios atrás do botão", () => {
  it("⭐ mostra só os preenchidos, na ordem em que o funil declara", () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    const rotulos = Array.from(
      screen.getByTestId("campos-do-contato-no-negocio").querySelectorAll("label"),
    ).map((l) => l.textContent);
    expect(rotulos).toEqual(["UTM source", "Observações"]);
    expect((screen.getByLabelText("UTM source") as HTMLInputElement).value).toBe("instagram");
    expect(screen.queryByLabelText("Formação")).toBeNull();
  });

  it("o botão diz quantos estão vazios e mostra todos, ainda na ordem declarada", () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar campos vazios (2)" }));
    const rotulos = Array.from(
      screen.getByTestId("campos-do-contato-no-negocio").querySelectorAll("label"),
    ).map((l) => l.textContent);
    expect(rotulos).toEqual(["UTM source", "Formação", "Idade", "Observações"]);
    fireEvent.click(screen.getByRole("button", { name: "Esconder campos vazios" }));
    expect(screen.queryByLabelText("Formação")).toBeNull();
  });

  it("nenhum preenchido: diz isso e oferece os vazios", () => {
    montar(<CamposDoContatoNoNegocio contato={contato({ custom_fields: {} })} podeEditar />);
    expect(screen.getByText("Nenhum campo do contato preenchido.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mostrar campos vazios (4)" })).toBeTruthy();
  });
});

describe("salvar grava o contato como a ficha grava", () => {
  it("⭐ manda o custom_fields INTEIRO pelo PATCH do contato, com o que não é campo preservado", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar campos vazios (2)" }));
    fireEvent.change(screen.getByLabelText("Formação"), { target: { value: "Medicina" } });
    fireEvent.change(screen.getByLabelText("UTM source"), { target: { value: "google" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar campos do contato" }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith({
      custom_fields: {
        observacoes: "Ligar à tarde",
        utm_source: "google",
        formacao: "Medicina",
        link_instagram: "instagram.com/ana",
        ghl_id: "abc123",
      },
    });
    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ["contact", "c-1"] }));
    expect(toast.success).toHaveBeenCalledWith("Campos do contato salvos.");
  });

  it("sem mudança não há o que salvar", () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    const salvar = screen.getByRole("button", { name: "Salvar campos do contato" });
    expect((salvar as HTMLButtonElement).disabled).toBe(true);
  });

  it("o rascunho é o que MUDOU: um valor gravado por outra tela no meio da edição não é pisado", async () => {
    const { rerender } = montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    fireEvent.change(screen.getByLabelText("UTM source"), { target: { value: "google" } });
    // O contato foi relido: a IA gravou `observacoes` enquanto o card estava aberto.
    const relido = contato({
      updated_at: "2026-11-24T10:05:00Z",
      custom_fields: { ...contato().custom_fields, observacoes: "Prefere WhatsApp" },
    });
    rerender(
      <QueryClientProvider client={cliente}>
        <CamposDoContatoNoNegocio contato={relido} podeEditar />
      </QueryClientProvider>,
    );
    expect((screen.getByLabelText("UTM source") as HTMLInputElement).value).toBe("google");
    fireEvent.click(screen.getByRole("button", { name: "Salvar campos do contato" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    const enviado = mutateAsync.mock.calls[0]![0] as { custom_fields: Record<string, unknown> };
    expect(enviado.custom_fields.observacoes).toBe("Prefere WhatsApp");
    expect(enviado.custom_fields.utm_source).toBe("google");
  });

  it("a régua do padrão barra antes da rede, com a frase do campo", async () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar campos vazios (2)" }));
    fireEvent.change(screen.getByLabelText("Idade"), { target: { value: "trinta" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar campos do contato" }));
    await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(0));
    expect(screen.getAllByText("Use só números.").length).toBeGreaterThan(0);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("descartar volta ao gravado", () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} podeEditar />);
    fireEvent.change(screen.getByLabelText("UTM source"), { target: { value: "google" } });
    fireEvent.click(screen.getByRole("button", { name: "Descartar alterações" }));
    expect((screen.getByLabelText("UTM source") as HTMLInputElement).value).toBe("instagram");
  });
});

describe("quem não pode gravar só lê", () => {
  it("sem permissão: campos desabilitados e nenhum botão de salvar", () => {
    montar(<CamposDoContatoNoNegocio contato={contato()} />);
    expect((screen.getByLabelText("UTM source") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Salvar campos do contato" })).toBeNull();
    // Ler os vazios continua permitido: é leitura.
    expect(screen.getByRole("button", { name: "Mostrar campos vazios (2)" })).toBeTruthy();
  });

  it("contato anonimizado (LGPD) é só leitura mesmo para quem pode editar", () => {
    montar(<CamposDoContatoNoNegocio contato={contato({ is_anonymized: true })} podeEditar />);
    expect((screen.getByLabelText("UTM source") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Salvar campos do contato" })).toBeNull();
  });
});

describe("a fiação", () => {
  it("o bloco do contato do dossiê (gaveta e página) desenha os campos do contato", () => {
    const texto = fonte("components/kanban/ContatoDoNegocio.tsx");
    expect(texto).toMatch(/<CamposDoContatoNoNegocio\b/);
  });

  it("o dossiê passa a permissão de gravar: agent+ e fora do suporte só-leitura", () => {
    const texto = fonte("components/kanban/LeadDossier.tsx");
    expect(texto).toMatch(/podeEditarCampos=\{podeEditarCamposDoContato\}/);
    expect(texto).toMatch(/support\?\.access_mode !== "support_readonly"/);
  });

  it("o componente lê as definições do funil padrão e grava pelo PATCH do contato", () => {
    const texto = fonte("components/kanban/CamposDoContatoNoNegocio.tsx");
    expect(texto).toMatch(/useDefaultPipeline\(/);
    expect(texto).toMatch(/camposPorEscopo\([^)]*\),\s*"contato"\)/);
    expect(texto).toMatch(/useUpdateContact\(/);
  });
});
