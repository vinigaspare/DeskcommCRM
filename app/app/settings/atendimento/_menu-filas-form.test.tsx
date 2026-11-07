import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIG_PADRAO } from "@/lib/atendimento/menu-filas/config";

import { MenuFilasForm } from "./_menu-filas-form";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

const patch = vi.fn(async () => ({}));
vi.mock("@/lib/api/client", () => ({ apiClient: { patch: (...a: unknown[]) => patch(...(a as [])) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const SETORES = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Vendas", membrosAtivos: 1 },
  { id: "22222222-2222-4222-8222-222222222222", name: "Suporte", membrosAtivos: 2 },
];

beforeEach(() => patch.mockClear());

describe("o menu de filas na tela", () => {
  it("com o módulo desligado, o gestor da empresa lê o que falta e a quem pedir", () => {
    render(<MenuFilasForm initial={CONFIG_PADRAO} moduloLigado={false} setores={[]} podeLigarModulo={false} />);
    expect(screen.getByTestId("menu-filas-modulo-desligado")).toHaveTextContent("peça a quem administra o servidor");
    expect(screen.queryByTestId("form-menu-filas")).not.toBeInTheDocument();
  });

  it("com o módulo desligado, quem administra o servidor recebe o caminho", () => {
    render(<MenuFilasForm initial={CONFIG_PADRAO} moduloLigado={false} setores={[]} podeLigarModulo />);
    expect(screen.getByRole("link", { name: "Administração › Sistema" })).toHaveAttribute("href", "/admin/sistema#modulo-setores");
  });

  it("sem setor cadastrado, aponta para onde cadastrar", () => {
    render(<MenuFilasForm initial={CONFIG_PADRAO} moduloLigado setores={[]} podeLigarModulo={false} />);
    expect(screen.getByTestId("menu-filas-sem-setor")).toBeInTheDocument();
    expect(screen.queryByTestId("menu-filas-incluir")).not.toBeInTheDocument();
  });

  it("incluir opções mostra a prévia do que o cliente vai ler e salva pela rota", () => {
    render(<MenuFilasForm initial={CONFIG_PADRAO} moduloLigado setores={SETORES} podeLigarModulo={false} />);
    fireEvent.change(screen.getByLabelText("Mensagem do menu"), { target: { value: "Com qual setor?" } });
    fireEvent.click(screen.getByTestId("menu-filas-incluir"));
    fireEvent.click(screen.getByTestId("menu-filas-incluir"));
    expect(screen.getByTestId("menu-filas-previa").textContent).toBe("Com qual setor?\n\n1 - Vendas\n2 - Suporte");
    fireEvent.change(screen.getByLabelText("Mensagem de opção inválida"), { target: { value: "Não entendi." } });
    fireEvent.click(screen.getByTestId("menu-filas-ativo"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar menu" }));
    expect(patch).toHaveBeenCalledWith(
      "/api/v1/settings/menu-filas",
      expect.objectContaining({ ativo: true, opcoes: [{ numero: 1, setor_id: SETORES[0]!.id }, { numero: 2, setor_id: SETORES[1]!.id }] }),
    );
  });

  it("ligado sem as mensagens, o botão não deixa salvar e diz o que falta", () => {
    render(<MenuFilasForm initial={CONFIG_PADRAO} moduloLigado setores={SETORES} podeLigarModulo={false} />);
    fireEvent.click(screen.getByTestId("menu-filas-incluir"));
    fireEvent.click(screen.getByTestId("menu-filas-ativo"));
    expect(screen.getByText("Escreva as duas mensagens para poder ligar.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar menu" })).toBeDisabled();
  });

  it("setor sem atendente ativo fica fora da prévia, e a tela diz por quê", () => {
    const comUmVazio = [SETORES[0]!, { ...SETORES[1]!, membrosAtivos: 0 }];
    render(
      <MenuFilasForm
        initial={{
          ...CONFIG_PADRAO,
          mensagem: "Com qual setor?",
          opcoes: [{ numero: 1, setor_id: SETORES[0]!.id }, { numero: 2, setor_id: SETORES[1]!.id }],
        }}
        moduloLigado
        setores={comUmVazio}
        podeLigarModulo={false}
      />,
    );
    expect(screen.getByTestId("menu-filas-setor-vazio-1")).toBeInTheDocument();
    expect(screen.getByTestId("menu-filas-previa").textContent).toBe("Com qual setor?\n\n1 - Vendas");
  });

  it("opção de setor apagado não aparece", () => {
    render(
      <MenuFilasForm
        initial={{ ...CONFIG_PADRAO, opcoes: [{ numero: 1, setor_id: "33333333-3333-4333-8333-333333333333" }] }}
        moduloLigado
        setores={SETORES}
        podeLigarModulo={false}
      />,
    );
    expect(screen.queryByTestId("menu-filas-opcao-0")).not.toBeInTheDocument();
  });
});
