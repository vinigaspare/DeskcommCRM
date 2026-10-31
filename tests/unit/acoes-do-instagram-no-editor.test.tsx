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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  type ActionItem,
} from "@/app/app/webhooks/_components/ActionConfigForm";

afterEach(() => cleanup());
beforeEach(() => vi.mocked(apiClient.get).mockReset());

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
          tela={{ posts: [], palavras: "", origem: "qualquer" }}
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
    expect(onTela).toHaveBeenLastCalledWith({ posts: [POST.id], palavras: "", origem: "qualquer" });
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
    expect(onTela).toHaveBeenLastCalledWith({ posts: [], palavras: "guia", origem: "qualquer" });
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
