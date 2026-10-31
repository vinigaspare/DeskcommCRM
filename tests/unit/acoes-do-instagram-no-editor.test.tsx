/**
 * Nautilus (9915): as ações do Instagram NO EDITOR DE REGRAS, a perna da tela.
 *
 * O que este arquivo prova:
 *
 *   1. `labels.ts` nomeia as duas ações e os dois gatilhos;
 *   2. `defaultActionConfig` nasce com a forma que o formulário precisa e,
 *      com o que a pessoa digita, passa no `createAutomationRuleSchema` (o
 *      mesmo `safeParse` que o RuleEditor roda antes do POST);
 *   3. o formulário das respostas adiciona e remove resposta, e o da DM leva o
 *      texto para a regra pelo `onChange`;
 *   4. a trava: as ações só aparecem no gatilho que as sustenta.
 *
 * A execução (resposta pública, resposta privada, janela de 24 h) vive com o
 * executor, em `lib/automation/actions/`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/api/client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn() },
}));

import {
  ACTION_LABELS,
  TRIGGER_LABELS,
  travaDaAcaoDoInstagram,
  type ActionType,
} from "@/app/app/webhooks/_components/labels";
import { apiClient } from "@/lib/api/client";
import { createAutomationRuleSchema } from "@/lib/schemas/webhooks";
import { ConfigDoGatilhoDoInstagram } from "@/app/app/webhooks/_components/ConfigDoGatilhoDoInstagram";
import {
  ActionConfigForm,
  defaultActionConfig,
  novoIdDeBotao,
  type ActionItem,
} from "@/app/app/webhooks/_components/ActionConfigForm";

afterEach(() => cleanup());
beforeEach(() => vi.mocked(apiClient.get).mockReset());

// jsdom não implementa captura de ponteiro; o Select do Radix lê isso ao abrir.
beforeAll(() => {
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
});

/** Abre o Select pelo rótulo acessível do gatilho e escolhe a opção pelo texto. */
function escolher(rotulo: string, opcao: string) {
  fireEvent.click(screen.getByRole("combobox", { name: rotulo }));
  fireEvent.click(screen.getByRole("option", { name: opcao }));
}

function montar(action: ActionItem, onChange = vi.fn()) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Pai({ inicial }: { inicial: ActionItem }) {
    const [atual, setAtual] = React.useState(inicial);
    return (
      <QueryClientProvider client={cliente}>
        <ActionConfigForm
          action={atual}
          onChange={(next) => {
            setAtual(next);
            onChange(next);
          }}
        />
      </QueryClientProvider>
    );
  }
  const utils = render(<Pai inicial={action} />);
  return { ...utils, onChange };
}

function regraCom(gatilho: string, acao: ActionItem) {
  return {
    name: "Guia pelo Instagram",
    trigger_event: gatilho,
    conditions: [],
    actions: [acao],
    trigger_config: {},
  };
}

describe("labels.ts nomeia as ações e os gatilhos do Instagram", () => {
  it("as duas ações estão no ACTION_LABELS, com frase própria", () => {
    const tipos = Object.keys(ACTION_LABELS) as ActionType[];
    expect(tipos).toContain("instagram_reply_comment");
    expect(tipos).toContain("instagram_send_dm");
    expect(ACTION_LABELS.instagram_reply_comment).toMatch(/público/);
    expect(ACTION_LABELS.instagram_send_dm).toMatch(/DM/);
  });

  it("os dois gatilhos estão no TRIGGER_LABELS", () => {
    expect(TRIGGER_LABELS["instagram.comment_received"]).toBe("Comentário no Instagram");
    expect(TRIGGER_LABELS["instagram.dm_received"]).toBe("DM no Instagram");
  });
});

describe("defaultActionConfig + o que a pessoa digita passa no schema", () => {
  it("responder o comentário nasce com uma resposta em branco, e preenchida salva", () => {
    const base = defaultActionConfig("instagram_reply_comment");
    expect(base).toEqual({ type: "instagram_reply_comment", config: { respostas: [""] } });
    // Em branco, a porta recusa: a regra não sai com resposta vazia.
    expect(createAutomationRuleSchema.safeParse(regraCom("instagram.comment_received", base)).success).toBe(false);

    const preenchida = { ...base, config: { respostas: ["Te mandei no Direct, {{nome}}!"] } } as ActionItem;
    const r = createAutomationRuleSchema.safeParse(regraCom("instagram.comment_received", preenchida));
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });

  it("a DM nasce com a mensagem em branco, e preenchida salva", () => {
    const base = defaultActionConfig("instagram_send_dm");
    expect(base).toEqual({ type: "instagram_send_dm", config: { mensagem: "" } });
    expect(createAutomationRuleSchema.safeParse(regraCom("instagram.dm_received", base)).success).toBe(false);

    const preenchida = { ...base, config: { mensagem: "Oi {{nome}}, aqui está o guia." } } as ActionItem;
    const r = createAutomationRuleSchema.safeParse(regraCom("instagram.dm_received", preenchida));
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });
});

describe("ActionConfigForm: os formulários do Instagram", () => {
  it("as respostas: adicionar, escrever e remover chegam na regra", () => {
    const { onChange } = montar(defaultActionConfig("instagram_reply_comment"));
    expect(screen.getByText("Uma resposta é sorteada a cada comentário. Use {{nome}} para o nome.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Resposta 1"), { target: { value: "Te mandei no Direct!" } });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar resposta/ }));
    fireEvent.change(screen.getByLabelText("Resposta 2"), { target: { value: "Olha o Direct" } });
    expect(onChange).toHaveBeenLastCalledWith({
      type: "instagram_reply_comment",
      config: { respostas: ["Te mandei no Direct!", "Olha o Direct"] },
    });

    fireEvent.click(screen.getByRole("button", { name: "Remover resposta 1" }));
    expect(onChange).toHaveBeenLastCalledWith({
      type: "instagram_reply_comment",
      config: { respostas: ["Olha o Direct"] },
    });
  });

  it("no máximo 10 respostas: o botão de adicionar some no teto", () => {
    montar({ type: "instagram_reply_comment", config: { respostas: Array.from({ length: 10 }, (_, i) => `r${i}`) } });
    expect(screen.queryByRole("button", { name: /Adicionar resposta/ })).toBeNull();
  });

  it("a DM: o texto chega na regra, e o aviso diz por onde ela sai", () => {
    const { onChange } = montar(defaultActionConfig("instagram_send_dm"));
    expect(screen.getByText(/sai como resposta privada/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "Segue o link" } });
    expect(onChange).toHaveBeenLastCalledWith({ type: "instagram_send_dm", config: { mensagem: "Segue o link" } });
  });
});

describe("a trava: a ação do Instagram só no gatilho que a sustenta", () => {
  it("responder o comentário só no gatilho de comentário", () => {
    expect(travaDaAcaoDoInstagram("instagram.comment_received", "instagram_reply_comment")).toBeNull();
    expect(travaDaAcaoDoInstagram("instagram.dm_received", "instagram_reply_comment")).not.toBeNull();
    expect(travaDaAcaoDoInstagram("lead.created", "instagram_reply_comment")).not.toBeNull();
  });

  it("a DM nos dois gatilhos do Instagram, e em nenhum outro", () => {
    expect(travaDaAcaoDoInstagram("instagram.comment_received", "instagram_send_dm")).toBeNull();
    expect(travaDaAcaoDoInstagram("instagram.dm_received", "instagram_send_dm")).toBeNull();
    expect(travaDaAcaoDoInstagram("message.received", "instagram_send_dm")).not.toBeNull();
  });

  it("as outras ações não têm trava do Instagram", () => {
    expect(travaDaAcaoDoInstagram("instagram.dm_received", "add_tag")).toBeNull();
  });
});

/**
 * O bloco do gatilho, o MESMO no editor em lista e no designer: o seletor de
 * posts lê a rota de posts, escolher um post chega na tela, e sem conta
 * conectada aparece o caminho para conectar.
 */
describe("ConfigDoGatilhoDoInstagram", () => {
  const POST = {
    id: "17900000000000001",
    legenda: "Comente GUIA que eu te mando",
    tipo: "IMAGE",
    miniatura: "https://scontent.cdninstagram.com/x.jpg",
    link: null,
    publicadoEm: null,
  };

  function montarGatilho(props: Partial<React.ComponentProps<typeof ConfigDoGatilhoDoInstagram>> = {}) {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onTela = vi.fn();
    const onUmaVezPorContato = vi.fn();
    render(
      <QueryClientProvider client={cliente}>
        <ConfigDoGatilhoDoInstagram
          evento="instagram.comment_received"
          tela={{ posts: [], palavras: "", origem: "qualquer", regra_id: "", botao_id: "" }}
          umaVezPorContato={false}
          onTela={onTela}
          onUmaVezPorContato={onUmaVezPorContato}
          {...props}
        />
      </QueryClientProvider>,
    );
    return { onTela, onUmaVezPorContato };
  }

  it("lista os posts e escolher um chega na tela", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { conectado: true, usuario: "loja", posts: [POST] } });
    const { onTela } = montarGatilho();
    expect(screen.getByText("Qualquer post")).toBeInTheDocument();
    const botao = await screen.findByRole("button", { pressed: false });
    fireEvent.click(botao);
    expect(onTela).toHaveBeenLastCalledWith({ posts: [POST.id], palavras: "", origem: "qualquer", regra_id: "", botao_id: "" });
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/canal-instagram/posts");
  });

  it("sem conta conectada, mostra o caminho para conectar", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { conectado: false, posts: [] } });
    montarGatilho();
    const link = await screen.findByRole("link", { name: "Conectar o Instagram" });
    expect(link).toHaveAttribute("href", "/app/settings/instagram");
  });

  it("palavras e o limite por pessoa avisam o pai", () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { conectado: true, posts: [] } });
    const { onTela, onUmaVezPorContato } = montarGatilho();
    fireEvent.change(screen.getByLabelText("Palavras-chave (qualquer uma)"), { target: { value: "guia" } });
    expect(onTela).toHaveBeenLastCalledWith({ posts: [], palavras: "guia", origem: "qualquer", regra_id: "", botao_id: "" });
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onUmaVezPorContato).toHaveBeenLastCalledWith(true);
  });

  it("no gatilho de DM, a origem aparece no lugar dos posts", () => {
    montarGatilho({ evento: "instagram.dm_received" });
    expect(screen.getByRole("combobox", { name: "Origem da DM" })).toBeInTheDocument();
    expect(screen.queryByText("Qualquer post")).toBeNull();
    expect(apiClient.get).not.toHaveBeenCalled();
  });
});

/**
 * Nautilus (9916): os botões da DM. Até 3, cada um com id curto gerado pela
 * tela (estável na edição), título com contador, tipo e endereço no de link. O
 * que sai do formulário passa no schema da regra.
 */
describe("ActionConfigForm: botões e imagem da DM (9916)", () => {
  type Dm = Extract<ActionItem, { type: "instagram_send_dm" }>;
  const ultimo = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.lastCall?.[0] as Dm;

  it("adiciona até 3 botões, com ids únicos no formato do schema, e remove", () => {
    const { onChange } = montar(defaultActionConfig("instagram_send_dm"));
    const adicionar = () => fireEvent.click(screen.getByRole("button", { name: /Adicionar botão/ }));
    adicionar();
    adicionar();
    adicionar();
    expect(screen.queryByRole("button", { name: /Adicionar botão/ }), "o teto de 3 botões não segurou").toBeNull();
    const ids = (ultimo(onChange).config.botoes ?? []).map((b) => b.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]{1,12}$/);

    fireEvent.click(screen.getByRole("button", { name: "Remover botão 2" }));
    expect(ultimo(onChange).config.botoes?.map((b) => b.id)).toEqual([ids[0], ids[2]]);
  });

  it("o id não muda quando a pessoa edita o título, e o contador acompanha", () => {
    const { onChange } = montar(defaultActionConfig("instagram_send_dm"));
    fireEvent.click(screen.getByRole("button", { name: /Adicionar botão/ }));
    const id = ultimo(onChange).config.botoes?.[0]?.id;
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Quero o guia" } });
    expect(ultimo(onChange).config.botoes?.[0]).toMatchObject({ id, titulo: "Quero o guia" });
    expect(screen.getByText("12/20")).toBeInTheDocument();
  });

  it("o de link mostra o endereço; trocar para continuar fluxo esconde o campo e tira a url", () => {
    const { onChange } = montar(defaultActionConfig("instagram_send_dm"));
    fireEvent.click(screen.getByRole("button", { name: /Adicionar botão/ }));
    fireEvent.change(screen.getByLabelText("Endereço do link (https)"), { target: { value: "https://exemplo.com.br/guia" } });
    expect(ultimo(onChange).config.botoes?.[0]?.url).toBe("https://exemplo.com.br/guia");

    escolher("Tipo do botão 1", "Continuar fluxo");
    expect(screen.queryByLabelText("Endereço do link (https)")).toBeNull();
    const botao = ultimo(onChange).config.botoes?.[0];
    expect(botao?.tipo).toBe("fluxo");
    expect(botao).not.toHaveProperty("url");
  });

  it("texto acima de 640 com botão mostra o aviso; sem botão, não", () => {
    const longo = "a".repeat(641);
    montar({ type: "instagram_send_dm", config: { mensagem: longo } });
    expect(screen.queryByText("Com botão, o texto vai até 640 caracteres.")).toBeNull();
    cleanup();
    montar({
      type: "instagram_send_dm",
      config: { mensagem: longo, botoes: [{ id: "abc123", titulo: "Ver", tipo: "fluxo" }] },
    });
    expect(screen.getByText("Com botão, o texto vai até 640 caracteres.")).toBeInTheDocument();
    expect(screen.getByTestId("contador-da-dm")).toHaveTextContent("641/640");
  });

  it("imagem em branco sai da config; preenchida entra", () => {
    const { onChange } = montar({ type: "instagram_send_dm", config: { mensagem: "Oi" } });
    const campo = screen.getByLabelText("Imagem (endereço https)");
    fireEvent.change(campo, { target: { value: "https://exemplo.com.br/capa.jpg" } });
    expect(ultimo(onChange).config.imagem_url).toBe("https://exemplo.com.br/capa.jpg");
    fireEvent.change(campo, { target: { value: "" } });
    expect(ultimo(onChange).config).not.toHaveProperty("imagem_url");
  });

  it("o que o formulário produz passa no schema da regra", () => {
    const { onChange } = montar(defaultActionConfig("instagram_send_dm"));
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "Oi {{nome}}, escolha:" } });
    fireEvent.change(screen.getByLabelText("Imagem (endereço https)"), { target: { value: "https://exemplo.com.br/capa.jpg" } });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar botão/ }));
    fireEvent.click(screen.getByRole("button", { name: /Adicionar botão/ }));
    const [titulo1, titulo2] = screen.getAllByLabelText("Título");
    const blocos = screen.getAllByTestId("botao-da-dm");
    fireEvent.change(titulo1!, { target: { value: "Ver o guia" } });
    fireEvent.change(within(blocos[0]!).getByLabelText("Endereço do link (https)"), {
      target: { value: "https://exemplo.com.br/guia" },
    });
    fireEvent.change(titulo2!, { target: { value: "Quero falar" } });
    fireEvent.click(within(blocos[1]!).getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: "Continuar fluxo" }));

    const acao = ultimo(onChange);
    expect(acao.config.botoes?.map((b) => b.tipo)).toEqual(["link", "fluxo"]);
    const r = createAutomationRuleSchema.safeParse(regraCom("instagram.dm_received", acao));
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });

  it("novoIdDeBotao não repete um id já usado", () => {
    const usados: string[] = [];
    for (let i = 0; i < 50; i++) usados.push(novoIdDeBotao(usados));
    expect(new Set(usados).size).toBe(50);
  });
});

/**
 * Nautilus (9916): o gatilho de clique em botão escolhe a automação (só as que
 * têm botão "continuar fluxo") e o botão dela.
 */
describe("ConfigDoGatilhoDoInstagram: gatilho de botão (9916)", () => {
  const REGRA_COM_BOTAO = "11111111-1111-4111-8111-111111111111";
  const REGRA_SEM_BOTAO = "22222222-2222-4222-8222-222222222222";
  const regra = (id: string, name: string, actions: unknown[]) => ({
    id,
    name,
    trigger_event: "instagram.comment_received",
    trigger_config: {},
    conditions: [],
    actions,
    is_active: true,
  });
  const dmComBotoes = {
    type: "instagram_send_dm",
    config: {
      mensagem: "Escolha",
      botoes: [
        { id: "lnk1", titulo: "Ver site", tipo: "link", url: "https://exemplo.com.br" },
        { id: "flx1", titulo: "Quero o guia", tipo: "fluxo" },
      ],
    },
  };
  const TELA = { posts: [], palavras: "", origem: "qualquer" as const, regra_id: "", botao_id: "" };

  function montarBotao(props: Partial<React.ComponentProps<typeof ConfigDoGatilhoDoInstagram>> = {}) {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onTela = vi.fn();
    function Pai() {
      const [tela, setTela] = React.useState(props.tela ?? TELA);
      return (
        <ConfigDoGatilhoDoInstagram
          evento="instagram.button_clicked"
          umaVezPorContato={false}
          onUmaVezPorContato={vi.fn()}
          {...props}
          tela={tela}
          onTela={(nova) => {
            setTela(nova);
            onTela(nova);
          }}
        />
      );
    }
    render(
      <QueryClientProvider client={cliente}>
        <Pai />
      </QueryClientProvider>,
    );
    return { onTela };
  }

  it("lista só a automação com botão continuar fluxo (também dentro de um se) e escolhe o botão", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: [
        regra(REGRA_COM_BOTAO, "Guia por comentário", [
          { type: "se", config: { combinar: "todas", condicoes: [], sim: [dmComBotoes], nao: [] } },
        ]),
        regra(REGRA_SEM_BOTAO, "Boas-vindas", [{ type: "add_tag", config: { tags: ["x"] } }]),
      ],
    });
    const { onTela } = montarBotao();
    await screen.findByRole("combobox", { name: "Automação" });
    fireEvent.click(screen.getByRole("combobox", { name: "Automação" }));
    expect(screen.queryByRole("option", { name: "Boas-vindas" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Guia por comentário" }));
    escolher("Botão", "Quero o guia");
    expect(screen.queryByRole("option", { name: "Ver site" })).toBeNull();
    expect(onTela).toHaveBeenLastCalledWith({ ...TELA, regra_id: REGRA_COM_BOTAO, botao_id: "flx1" });
  });

  it("sem automação com botão, mostra o caminho para criar um", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: [regra(REGRA_SEM_BOTAO, "Boas-vindas", [])] });
    montarBotao();
    expect(await screen.findByText(/Nenhuma automação tem botão Continuar fluxo ainda/)).toBeInTheDocument();
  });

  it("a automação aberta entra com as ações da tela, ainda sem salvar", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: [regra(REGRA_SEM_BOTAO, "Esta mesma", [])] });
    montarBotao({ regraAtual: { id: REGRA_SEM_BOTAO, name: "Esta mesma", actions: [dmComBotoes] } });
    await screen.findByRole("combobox", { name: "Automação" });
    escolher("Automação", "Esta mesma");
    escolher("Botão", "Quero o guia");
    expect(screen.queryByText(/Nenhuma automação tem botão/)).toBeNull();
  });
});
