/**
 * NAUTILUS, base E: as peças da fundação (Etapa 1 do plano de 16/11/2026).
 *
 * Mede o comportamento de cada peça nova, não a aparência: quem prova a
 * aparência é o print real e a página `/design`. O contraste dos tokens está em
 * `lib/nautilus/base-e.test.ts`.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CabecalhoDaTela, NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { ItemDaLinhaDoTempo, LinhaDoTempo } from "@/components/ui/linha-do-tempo";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { AnelDeProgresso, BarraDeProgresso } from "@/components/ui/progresso";
import { BarraDeAcoesEmMassa } from "@/components/ui/table";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));

afterEach(cleanup);

describe("cabeçalho da tela", () => {
  const abas = [
    { href: "/app/inbox", rotulo: "Conversas", ativa: true },
    { href: "/app/equipe", rotulo: "Chat da equipe", ativa: false },
  ];

  it("o título é o h1 da página por padrão, um só", () => {
    render(<CabecalhoDaTela titulo="Conversas" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Conversas");
  });

  it("na casca, enquanto a tela de baixo ainda tem o próprio h1, o título não é título", () => {
    render(<CabecalhoDaTela titulo="Conversas" tituloComo="div" />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("Conversas")).toBeInTheDocument();
  });

  it("as abas são links de uma navegação com nome, e só a aberta é a página atual", () => {
    render(<CabecalhoDaTela titulo="Conversas" abas={abas} rotuloDasAbas="Telas de Conversas" />);
    const nav = screen.getByRole("navigation", { name: "Telas de Conversas" });
    const links = [...nav.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/app/inbox", "/app/equipe"]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual(["page", null]);
  });

  it("sem abas não desenha navegação vazia", () => {
    render(<CabecalhoDaTela titulo="Agenda" />);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("saudação e data só aparecem quando a tela as passa (o Início)", () => {
    const { rerender } = render(<CabecalhoDaTela titulo="Início" />);
    expect(screen.queryByText("Boa tarde, Marina")).toBeNull();
    rerender(<CabecalhoDaTela titulo="Início" saudacao="Boa tarde, Marina" data="Sábado, 14 de novembro" />);
    expect(screen.getByText("Boa tarde, Marina")).toBeInTheDocument();
    expect(screen.getByText("Sábado, 14 de novembro")).toBeInTheDocument();
  });

  it("o estado da conexão vem escrito, não só na cor do ponto", () => {
    render(<CabecalhoDaTela titulo="Conversas" conexoes={[{ rotulo: "WhatsApp conectado", estado: "ok" }]} />);
    expect(screen.getByText("WhatsApp conectado")).toBeInTheDocument();
  });

  it("só o cabeçalho da casca publica a altura e abre lugar para o botão da tela", () => {
    const { container, rerender } = render(<CabecalhoDaTela titulo="Conversas" abas={abas} />);
    expect(container.querySelector("[data-abas-do-grupo]")).toBeNull();
    expect(container.querySelector("[data-cabecalho-direita]")).toBeNull();
    rerender(<CabecalhoDaTela titulo="Conversas" abas={abas} marcador="com-abas" />);
    expect(container.querySelector('[data-abas-do-grupo="com-abas"]')).not.toBeNull();
    expect(container.querySelector("[data-cabecalho-direita]")).not.toBeNull();
  });

  it("a tela põe o botão principal dentro do cabeçalho da casca", async () => {
    render(
      <>
        <CabecalhoDaTela titulo="Conversas" marcador="so-titulo" />
        <main>
          <NoCabecalho>
            <Button onClick={() => undefined}>Nova conversa</Button>
          </NoCabecalho>
        </main>
      </>,
    );
    const botao = await screen.findByRole("button", { name: "Nova conversa" });
    expect(botao.closest("[data-cabecalho-da-tela]")).not.toBeNull();
    expect(botao.closest("main")).toBeNull();
  });

  it("fora da casca, o que a tela mandaria ao cabeçalho não aparece solto", () => {
    render(
      <NoCabecalho>
        <Button onClick={() => undefined}>Nova conversa</Button>
      </NoCabecalho>,
    );
    expect(screen.queryByRole("button", { name: "Nova conversa" })).toBeNull();
  });
});

describe("controle segmentado", () => {
  const opcoes = [
    { id: "hoje", rotulo: "Hoje" },
    { id: "semana", rotulo: "Semana", contador: 12 },
    { id: "mes", rotulo: "Mês", desligada: true },
  ] as const;

  it("marca a opção escolhida e avisa quando outra é apertada", () => {
    const onMudar = vi.fn();
    render(<ControleSegmentado rotulo="Período" opcoes={opcoes} valor="hoje" onMudar={onMudar} />);
    expect(screen.getByRole("group", { name: "Período" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hoje" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Semana/ }));
    expect(onMudar).toHaveBeenCalledWith("semana");
  });

  it("opção desligada não responde ao clique", () => {
    const onMudar = vi.fn();
    render(<ControleSegmentado rotulo="Período" opcoes={opcoes} valor="hoje" onMudar={onMudar} />);
    fireEvent.click(screen.getByRole("button", { name: "Mês" }));
    expect(onMudar).not.toHaveBeenCalled();
  });

  it("carregando: o grupo diz que está ocupado", () => {
    render(<ControleSegmentado rotulo="Período" opcoes={opcoes} valor="hoje" onMudar={() => undefined} carregando />);
    expect(screen.getByRole("group", { name: "Período" })).toHaveAttribute("aria-busy", "true");
  });

  it("vazio: sem opções não desenha nada", () => {
    const { container } = render(<ControleSegmentado rotulo="Período" opcoes={[]} valor="" onMudar={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("botão", () => {
  it("carregando: não aceita clique e diz que está ocupado", () => {
    const onClick = vi.fn();
    render(
      <Button carregando onClick={onClick}>
        Salvando
      </Button>,
    );
    const botao = screen.getByRole("button", { name: "Salvando" });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAttribute("aria-busy", "true");
    fireEvent.click(botao);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("em repouso não carrega `aria-busy`", () => {
    render(<Button onClick={() => undefined}>Salvar</Button>);
    expect(screen.getByRole("button", { name: "Salvar" })).not.toHaveAttribute("aria-busy");
  });
});

describe("barra e anel de progresso", () => {
  it("a barra anuncia o valor e o máximo", () => {
    render(<BarraDeProgresso valor={31} maximo={64} rotulo="Qualificado" />);
    const barra = screen.getByRole("progressbar", { name: "Qualificado" });
    expect(barra).toHaveAttribute("aria-valuenow", "31");
    expect(barra).toHaveAttribute("aria-valuemax", "64");
  });

  it("sem valor está carregando: não inventa zero", () => {
    render(<BarraDeProgresso rotulo="Qualificado" />);
    const barra = screen.getByRole("progressbar", { name: "Qualificado" });
    expect(barra).toHaveAttribute("aria-busy", "true");
    expect(barra).not.toHaveAttribute("aria-valuenow");
  });

  it("o anel não passa de uma volta nem desenha valor negativo", () => {
    const { container, rerender } = render(<AnelDeProgresso valor={250} rotulo="Meta" />);
    const traco = () => Number(container.querySelector(".ds-anel-valor")!.getAttribute("stroke-dashoffset"));
    expect(traco()).toBeCloseTo(0);
    rerender(<AnelDeProgresso valor={-10} rotulo="Meta" />);
    const volta = Number(container.querySelector(".ds-anel-valor")!.getAttribute("stroke-dasharray"));
    expect(traco()).toBeCloseTo(volta);
  });
});

describe("barra de ações em massa", () => {
  it("não existe enquanto nada está selecionado", () => {
    const { container } = render(
      <BarraDeAcoesEmMassa selecionados={0} rotulo="selecionados" rotuloLimpar="Limpar" onLimpar={() => undefined}>
        <Button onClick={() => undefined}>Etiquetar</Button>
      </BarraDeAcoesEmMassa>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("surge com a contagem, as ações e o jeito de limpar", () => {
    const onLimpar = vi.fn();
    render(
      <BarraDeAcoesEmMassa selecionados={2} rotulo="selecionados" rotuloLimpar="Limpar" onLimpar={onLimpar}>
        <Button onClick={() => undefined}>Etiquetar</Button>
      </BarraDeAcoesEmMassa>,
    );
    expect(screen.getByRole("toolbar", { name: "2 selecionados" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Etiquetar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar" }));
    expect(onLimpar).toHaveBeenCalledOnce();
  });
});

describe("lista agrupada e linha do tempo", () => {
  it("a linha vira link, botão ou texto parado, conforme o que recebe", () => {
    const onClick = vi.fn();
    render(
      <ListaAgrupada aria-label="Esperando resposta">
        <LinhaDaLista titulo="Juliana Prado" href="/app/inbox" />
        <LinhaDaLista titulo="Rafael Costa" onClick={onClick} />
        <LinhaDaLista titulo="Bruno Almeida" />
      </ListaAgrupada>,
    );
    expect(screen.getByRole("link", { name: /Juliana Prado/ })).toHaveAttribute("href", "/app/inbox");
    fireEvent.click(screen.getByRole("button", { name: /Rafael Costa/ }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByText("Bruno Almeida").closest("a, button")).toBeNull();
  });

  it("carregando e vazio são estados da lista, não uma lista em branco", () => {
    const { rerender } = render(
      <ListaAgrupada aria-label="Esperando resposta" carregando>
        {null}
      </ListaAgrupada>,
    );
    expect(screen.getByRole("list", { name: "Esperando resposta" })).toHaveAttribute("aria-busy", "true");
    rerender(
      <ListaAgrupada aria-label="Esperando resposta" vazio={<p>Ninguém esperando</p>}>
        {[]}
      </ListaAgrupada>,
    );
    expect(screen.getByText("Ninguém esperando")).toBeInTheDocument();
  });

  it("a linha do tempo marca o item de agora", () => {
    render(
      <LinhaDoTempo aria-label="Agenda de hoje">
        <ItemDaLinhaDoTempo hora="9h" feito>
          Marcos Vieira · Avaliação
        </ItemDaLinhaDoTempo>
        <ItemDaLinhaDoTempo hora="10h30" atual>
          Juliana Prado · Limpeza
        </ItemDaLinhaDoTempo>
      </LinhaDoTempo>,
    );
    const itens = screen.getAllByRole("listitem");
    expect(itens.map((i) => i.getAttribute("aria-current"))).toEqual([null, "step"]);
    expect(itens[1]).toHaveTextContent("10h30");
  });
});
