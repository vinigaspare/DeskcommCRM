/**
 * Passo 1.4 do pós-virada: os 8 componentes base que faltavam em
 * `components/ui`, cada um provado pelo teclado e pelo que o leitor de tela
 * recebe (papel, nome e estado). Quem usa só o teclado tem de conseguir fazer
 * tudo o que o mouse faz, e o leitor tem de ouvir o mesmo que a tela mostra.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ptBR } from "date-fns/locale";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Accordion } from "@/components/ui/accordion";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, filtrarComandos } from "@/components/ui/command";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useLocaleDeData: () => ptBR }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

describe("caixa de seleção", () => {
  it("espaço marca e o leitor ouve caixa de seleção marcada", async () => {
    render(
      <label>
        <Checkbox /> Aceito
      </label>,
    );
    const caixa = screen.getByRole("checkbox", { name: "Aceito" });
    caixa.focus();
    await userEvent.keyboard(" ");
    expect((caixa as HTMLInputElement).checked).toBe(true);
  });

  it("parte marcada vira estado misto", () => {
    render(<Checkbox aria-label="Todos" indeterminate />);
    expect((screen.getByRole("checkbox", { name: "Todos" }) as HTMLInputElement).indeterminate).toBe(true);
  });
});

describe("opção única", () => {
  function Grupo() {
    const [v, setV] = React.useState("a");
    return (
      <RadioGroup aria-label="Plano" value={v} onValueChange={setV}>
        <RadioGroupItem value="a" label="Mensal" />
        <RadioGroupItem value="b" label="Anual" description="Dois meses de graça" />
      </RadioGroup>
    );
  }

  it("o grupo tem nome, as opções têm nome e a explicação vai junto", () => {
    render(<Grupo />);
    const grupo = screen.getByRole("radiogroup", { name: "Plano" });
    expect(within(grupo).getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "Anual" }).getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Dois meses de graça").id).toBe(
      screen.getByRole("radio", { name: "Anual" }).getAttribute("aria-describedby"),
    );
  });

  it("Tab entra na marcada e a seta escolhe a próxima", async () => {
    render(<Grupo />);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Mensal" }));
    await userEvent.keyboard("{ArrowDown}");
    expect((screen.getByRole("radio", { name: "Anual" }) as HTMLInputElement).checked).toBe(true);
  });
});

describe("comando", () => {
  const escolhido = vi.fn();
  const itens = [
    { id: "1", rotulo: "Abrir Configurações", grupo: "Ir para", aoEscolher: () => escolhido("config") },
    { id: "2", rotulo: "Nova conversa", grupo: "Criar", aoEscolher: () => escolhido("conversa") },
    { id: "3", rotulo: "Novo contato", grupo: "Criar", palavras: "cliente", aoEscolher: () => escolhido("contato") },
  ];

  it("busca sem acento e por palavra que não está no rótulo", () => {
    expect(filtrarComandos(itens, "configuracoes").map((i) => i.id)).toEqual(["1"]);
    expect(filtrarComandos(itens, "cliente").map((i) => i.id)).toEqual(["3"]);
  });

  it("setas mudam a opção ativa e Enter executa", async () => {
    render(<Command itens={itens} rotulo="Comandos" vazio="Nada achado" contagem={(n) => `${n} resultados`} />);
    const caixa = screen.getByRole("combobox", { name: "Comandos" });
    caixa.focus();
    await userEvent.keyboard("{ArrowDown}");
    const ativo = caixa.getAttribute("aria-activedescendant");
    expect(document.getElementById(ativo!)?.textContent).toBe("Nova conversa");
    expect(screen.getByRole("option", { name: "Nova conversa" }).getAttribute("aria-selected")).toBe("true");
    await userEvent.keyboard("{Enter}");
    expect(escolhido).toHaveBeenCalledWith("conversa");
  });

  it("digitar filtra, o leitor ouve o total e Esc limpa", async () => {
    render(<Command itens={itens} rotulo="Comandos" vazio="Nada achado" contagem={(n) => `${n} resultados`} />);
    const caixa = screen.getByRole("combobox", { name: "Comandos" });
    await userEvent.type(caixa, "novo");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByText("1 resultados")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect((caixa as HTMLInputElement).value).toBe("");
  });
});

describe("campo com erro embaixo", () => {
  it("rótulo nomeia, dica descreve e o erro troca a dica e marca o campo", () => {
    const { rerender } = render(
      <Field label="E-mail" hint="O endereço da empresa">
        <Input />
      </Field>,
    );
    const campo = screen.getByRole("textbox", { name: "E-mail" });
    expect(document.getElementById(campo.getAttribute("aria-describedby")!)?.textContent).toBe("O endereço da empresa");
    rerender(
      <Field label="E-mail" hint="O endereço da empresa" error="Falta o @">
        <Input />
      </Field>,
    );
    expect(campo.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe("Falta o @");
    expect(document.getElementById(campo.getAttribute("aria-describedby")!)?.textContent).toBe("Falta o @");
    expect(screen.queryByText("O endereço da empresa")).toBeNull();
  });
});

describe("sanfona", () => {
  const partes = [
    { id: "a", titulo: "Horários", conteudo: "Seg a sex" },
    { id: "b", titulo: "Endereço", conteudo: "Rua 1" },
    { id: "c", titulo: "Pagamento", conteudo: "Pix" },
  ];

  it("Enter abre, a região ganha o nome do cabeçalho, e só uma fica aberta", async () => {
    render(<Accordion partes={partes} />);
    const horarios = screen.getByRole("button", { name: "Horários" });
    horarios.focus();
    await userEvent.keyboard("{Enter}");
    expect(horarios.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("region", { name: "Horários" }).textContent).toBe("Seg a sex");
    await userEvent.click(screen.getByRole("button", { name: "Endereço" }));
    expect(horarios.getAttribute("aria-expanded")).toBe("false");
  });

  it("setas, Home e End andam entre os cabeçalhos", async () => {
    render(<Accordion partes={partes} />);
    screen.getByRole("button", { name: "Horários" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Endereço");
    await userEvent.keyboard("{End}");
    expect(document.activeElement?.textContent).toBe("Pagamento");
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Horários");
  });
});

describe("gaveta", () => {
  it("abre como diálogo com nome, prende o foco e Esc devolve a quem abriu", async () => {
    render(
      <Drawer>
        <DrawerTrigger>Filtros</DrawerTrigger>
        <DrawerContent titulo="Filtrar conversas">
          <button type="button">Aplicar</button>
        </DrawerContent>
      </Drawer>,
    );
    const gatilho = screen.getByRole("button", { name: "Filtros" });
    await userEvent.click(gatilho);
    const dialogo = screen.getByRole("dialog", { name: "Filtrar conversas" });
    expect(dialogo.contains(document.activeElement)).toBe(true);
    await userEvent.tab();
    await userEvent.tab();
    expect(dialogo.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(gatilho);
  });
});

describe("trilha de navegação", () => {
  it("é navegação com nome, e a última parte é a página atual, sem link", () => {
    render(
      <Breadcrumb
        rotulo="Você está em"
        partes={[
          { rotulo: "Configurações", href: "/app/settings" },
          { rotulo: "Sua empresa", href: "/app/settings/tenant" },
          { rotulo: "Marca" },
        ]}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Você está em" });
    expect(within(nav).getAllByRole("link")).toHaveLength(2);
    const atual = within(nav).getByText("Marca");
    expect(atual.getAttribute("aria-current")).toBe("page");
    expect(atual.closest("a")).toBeNull();
  });
});

describe("calendário", () => {
  const HOJE = new Date(2026, 10, 2);

  it("é grade com o mês no nome, e só um dia entra no Tab", () => {
    render(<Calendar today={HOJE} onSelect={vi.fn()} />);
    const grade = screen.getByRole("grid", { name: "novembro 2026" });
    const tabulaveis = within(grade)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("tabindex") === "0");
    expect(tabulaveis).toHaveLength(1);
    expect(tabulaveis[0]!.getAttribute("aria-label")).toBe("segunda-feira, 2 de novembro de 2026");
    expect(tabulaveis[0]!.getAttribute("aria-current")).toBe("date");
  });

  it("setas andam dia e semana, Page Down troca o mês e Enter escolhe", async () => {
    const escolher = vi.fn();
    render(<Calendar today={HOJE} onSelect={escolher} />);
    screen.getByRole("button", { name: "segunda-feira, 2 de novembro de 2026" }).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("terça-feira, 10 de novembro de 2026");
    await userEvent.keyboard("{PageDown}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("quinta-feira, 10 de dezembro de 2026");
    expect(screen.getByRole("grid", { name: "dezembro 2026" })).toBeTruthy();
    await userEvent.keyboard("{Enter}");
    expect(escolher).toHaveBeenCalledWith(new Date(2026, 11, 10));
  });

  it("dia desligado é anunciado e não se escolhe", async () => {
    const escolher = vi.fn();
    render(<Calendar today={HOJE} onSelect={escolher} disabled={(d) => d < HOJE} />);
    const ontem = screen.getByRole("button", { name: "domingo, 1 de novembro de 2026" });
    expect(ontem.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(ontem);
    expect(escolher).not.toHaveBeenCalled();
  });
});
