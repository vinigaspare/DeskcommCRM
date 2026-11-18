/**
 * NAUTILUS, base E, Etapa 2: as peças do Início e do Radar.
 *
 * Mede o comportamento das peças novas. A aparência é provada pelo print real
 * da Clínica Sorriso ao lado do desenho.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AvatarDoContato, iniciaisDoNome } from "@/components/nautilus/AvatarDoContato";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { ResumoDoDia } from "@/components/nautilus/ResumoDoDia";
import { saudacaoComNome } from "@/lib/nautilus/saudacao";

afterEach(cleanup);

describe("cartão de número", () => {
  it("com endereço, o cartão inteiro é o link: número sem lugar para agir é enfeite", () => {
    render(<CartaoDeNumero rotulo="Esperando resposta" valor="18" href="/app/inbox" />);
    const link = screen.getByRole("link", { name: /Esperando resposta/ });
    expect(link).toHaveAttribute("href", "/app/inbox");
    expect(link).toHaveTextContent("18");
  });

  it("sem endereço não vira link", () => {
    render(<CartaoDeNumero rotulo="Crítico" valor="7" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("7")).toBeInTheDocument();
  });

  it("leitura que falhou diz isso em vez de mostrar zero", () => {
    render(<CartaoDeNumero rotulo="Novos contatos" valor="0" falhou="Não foi possível carregar agora." />);
    expect(screen.getByText("Não foi possível carregar agora.")).toBeInTheDocument();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("carregando não mostra número nenhum", () => {
    const { container } = render(<CartaoDeNumero rotulo="Novos contatos" valor="23" carregando />);
    expect(screen.queryByText("23")).toBeNull();
    expect(container.querySelector("[aria-busy]")).not.toBeNull();
  });

  it("valor comprido (dinheiro) desce um degrau de tamanho em vez de ser cortado", () => {
    const { rerender } = render(<CartaoDeNumero rotulo="Vendido no mês" valor="R$ 48.720" />);
    const numero = screen.getByText("R$ 48.720");
    expect(numero).toHaveAttribute("data-comprido");
    expect(numero.className).not.toContain("truncate");
    rerender(<CartaoDeNumero rotulo="Novos contatos" valor="23" />);
    expect(screen.getByText("23")).not.toHaveAttribute("data-comprido");
  });
});

describe("cartão de resumo", () => {
  it("a frase e as ações, cada uma com o lugar onde se resolve", () => {
    render(
      <ResumoDoDia
        titulo="Resumo do dia"
        acoes={[
          { rotulo: "Responder as 18 conversas", href: "/app/inbox" },
          { rotulo: "Ver 1 negócio parado", href: "/app/radar" },
        ]}
      >
        23 contatos novos hoje.
      </ResumoDoDia>,
    );
    expect(screen.getByRole("region", { name: "Resumo do dia" })).toHaveTextContent("23 contatos novos hoje.");
    expect(screen.getByRole("link", { name: "Responder as 18 conversas" })).toHaveAttribute("href", "/app/inbox");
    expect(screen.getByRole("link", { name: "Ver 1 negócio parado" })).toHaveAttribute("href", "/app/radar");
  });

  it("sem ação não desenha lista vazia", () => {
    render(<ResumoDoDia titulo="Resumo do dia">Ninguém esperando resposta agora.</ResumoDoDia>);
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("avatar do contato", () => {
  it("as iniciais são a primeira e a última palavra do nome", () => {
    expect(iniciaisDoNome("Juliana Prado")).toBe("JP");
    expect(iniciaisDoNome("Maria da Silva Souza")).toBe("MS");
    expect(iniciaisDoNome("Bruno")).toBe("B");
    expect(iniciaisDoNome("+55 11 98765-4321")).toBe("?");
  });

  it("o canal vem escrito, não só na cor do selo", () => {
    render(<AvatarDoContato nome="Rafael Costa" canal="instagram" />);
    expect(screen.getByText("Instagram")).toBeInTheDocument();
  });

  it("canal desconhecido ou ausente fica sem selo", () => {
    const { container, rerender } = render(<AvatarDoContato nome="Rafael Costa" canal="telegrama" />);
    expect(container.querySelector("[title]")).toBeNull();
    rerender(<AvatarDoContato nome="Rafael Costa" />);
    expect(container.querySelector("[title]")).toBeNull();
  });

  it("só pede a foto quando o contato tem foto", () => {
    const { container, rerender } = render(<AvatarDoContato nome="Rafael Costa" contatoId="c1" temFoto />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/v1/contacts/c1/avatar");
    rerender(<AvatarDoContato nome="Rafael Costa" contatoId="c1" />);
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("saudação", () => {
  it("leva o primeiro nome, e sem nome fica só a saudação", () => {
    expect(saudacaoComNome("Boa tarde", "Marina Alves")).toBe("Boa tarde, Marina");
    expect(saudacaoComNome("Boa tarde", null)).toBe("Boa tarde");
    expect(saudacaoComNome("Boa tarde", "   ")).toBe("Boa tarde");
  });
});
