/**
 * A ligação da IA pela ElevenLabs Agents (6.6, parte 1): o cliente fala com a
 * API como ela pede, o agente nasce com o que funcionou nas ligações de teste e
 * a conversa lida vira transcrição e resultado do CRM.
 */
import { describe, expect, it, vi } from "vitest";

import { configuracaoDoAgente, promptDaLigacao, resultadoColetado } from "./agente";
import { identificadorDoRamal, lerConversa, pedirLigacao, salvarNumero, validarChave } from "./cliente";
import { avaliacaoDaConversa, turnosDaConversa } from "./acompanhar";

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}
const corpoDe = (f: ReturnType<typeof vi.fn>, i = 0) => JSON.parse((f.mock.calls[i] as unknown as [string, RequestInit])[1].body as string);

describe("cliente da ElevenLabs", () => {
  it("pede a ligação com a chave no cabeçalho, o número com +, a missão no prompt e as variáveis", async () => {
    const f = vi.fn(async () => resposta({ success: true, conversation_id: "conv_1", sip_call_id: "otb_1" }));
    const r = await pedirLigacao(
      "chave",
      { agenteId: "agent_1", numeroId: "phnum_1", destino: "55 (54) 99999-0000", prompt: "missão", variaveis: { ligacao_id: "l1" } },
      f as never,
    );
    expect(r).toEqual({ conversaId: "conv_1" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call");
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("chave");
    expect(url).not.toContain("chave");
    expect(corpoDe(f)).toEqual({
      agent_id: "agent_1",
      agent_phone_number_id: "phnum_1",
      to_number: "+5554999990000",
      conversation_initiation_client_data: {
        conversation_config_override: { agent: { prompt: { prompt: "missão" } } },
        dynamic_variables: { ligacao_id: "l1" },
      },
    });
  });

  it("leva o nome da pessoa e a empresa como palavras-chave da transcrição (ligação de 24/11/2026)", async () => {
    const f = vi.fn(async () => resposta({ success: true, conversation_id: "conv_1" }));
    await pedirLigacao(
      "chave",
      { agenteId: "a", numeroId: "n", destino: "5554999990000", prompt: "missão", variaveis: {}, palavrasChave: ["Vinicius", "Empresa Beta"] },
      f as never,
    );
    expect(corpoDe(f).conversation_initiation_client_data.conversation_config_override.asr).toEqual({ keywords: ["Vinicius", "Empresa Beta"] });
  });

  it("ligação que a ElevenLabs não iniciou lança", async () => {
    const f = vi.fn(async () => resposta({ success: false, message: "x" }));
    await expect(
      pedirLigacao("k", { agenteId: "a", numeroId: "n", destino: "5554999990000", prompt: "", variaveis: {} }, f as never),
    ).rejects.toMatchObject({ codigo: "nao_iniciou" });
  });

  it("cadastra o ramal com G.711 fixo, TCP, credencial e identificador único", async () => {
    const f = vi.fn(async () => resposta({ phone_number_id: "phnum_9" }));
    const id = await salvarNumero("k", null, { host: "empresa.api4com.com", porta: 9999, usuario: "1045", senha: "s3nh4" }, "Ramal", f as never);
    expect(id).toBe("phnum_9");
    const corpo = corpoDe(f);
    expect(corpo.phone_number).toBe("empresa-1045");
    expect(corpo.outbound_trunk_config).toMatchObject({
      address: "empresa.api4com.com:9999",
      transport: "tcp",
      enabled_codecs: ["PCMA/8000", "PCMU/8000"],
      credentials: { username: "1045", password: "s3nh4" },
    });
    expect(identificadorDoRamal({ host: "x.api4com.com", usuario: "7" })).toBe("x-7");
  });

  it("chave recusada (401) é falso; erro de rede lança", async () => {
    expect(await validarChave("k", vi.fn(async () => resposta({ detail: { code: "unauthorized" } }, 401)) as never)).toBe(false);
    expect(await validarChave("k", vi.fn(async () => resposta({ agents: [] })) as never)).toBe(true);
    await expect(validarChave("k", vi.fn(async () => { throw new TypeError("rede"); }) as never)).rejects.toMatchObject({ codigo: "rede" });
  });

  it("lê a conversa: status, turnos, duração, créditos, resumo e dados coletados", async () => {
    const f = vi.fn(async () =>
      resposta({
        status: "done",
        transcript: [
          { role: "user", message: "Alô?", time_in_call_secs: 1 },
          { role: "agent", message: "Oi, Renan!", time_in_call_secs: 2 },
          { role: "agent", message: null, time_in_call_secs: 3 },
        ],
        metadata: { call_duration_secs: 76, cost: 570, termination_reason: "end_call tool was called." },
        analysis: { transcript_summary: "Resumo.", data_collection_results: { resultado: { value: "sem_interesse" }, observacao: { value: null } } },
      }),
    );
    const c = await lerConversa("k", "conv_1", f as never);
    expect(c).toMatchObject({ status: "done", duracaoS: 76, custo: 570, resumo: "Resumo.", dados: { resultado: "sem_interesse", observacao: null } });
    expect(c.transcript).toHaveLength(3);
  });
});

describe("agente da ElevenLabs", () => {
  it("nasce esperando quem atendeu, desligando sem interrupção, com caixa postal e o resultado a coletar", () => {
    const cfg = configuracaoDoAgente({ nome: "Voz", systemPrompt: "Você é...", duracaoMaximaS: 900 });
    const agente = cfg.conversation_config.agent;
    expect(agente.first_message).toBe("");
    expect(agente.language).toBe("pt");
    expect(agente.prompt.built_in_tools.end_call.disable_interruptions).toBe(true);
    expect(agente.prompt.built_in_tools.voicemail_detection.params.voicemail_message).toBe("");
    expect(cfg.conversation_config.conversation).toEqual({ max_duration_seconds: 900 });
    expect(cfg.platform_settings.overrides.conversation_config_override.agent.prompt.prompt).toBe(true);
    expect(cfg.platform_settings.data_collection.resultado.enum).toContain("pediu_humano");
  });

  it("usa a transcrição ao vivo nova, transcreve de novo a fala perdida e aceita palavras-chave por ligação", () => {
    const cfg = configuracaoDoAgente({ nome: "Voz", systemPrompt: "Você é..." });
    expect(cfg.conversation_config.asr.provider).toBe("scribe_v3_live");
    expect(cfg.conversation_config.turn.retranscribe_on_turn_timeout).toBe(true);
    expect(cfg.conversation_config.turn).toMatchObject({ turn_eagerness: "eager", speculative_turn: true });
    expect(cfg.conversation_config.agent.prompt).toMatchObject({ reasoning_effort: "none", thinking_budget: 0 });
    expect(cfg.platform_settings.overrides.conversation_config_override.asr.keywords).toBe(true);
    expect(cfg.platform_settings.data_collection.resultado.description).toContain("numero_errado\" só quando");
    expect(cfg.platform_settings.data_collection.resultado.description).toContain("pediu_humano: quer marcar um horário");
  });

  it("o prompt da ligação leva a missão no jeito de falar da ElevenLabs, sem a ferramenta de registro", () => {
    const p = promptDaLigacao("Base.", {
      motivo: "qualificar",
      empresa: "Clínica Beta",
      primeiroNome: "Renan",
      negocio: "Implante",
      etapa: null,
      horarioMarcado: null,
      observacao: null,
    });
    expect(p.startsWith("Base.")).toBe(true);
    expect(p).toContain("para Renan");
    expect(p).toContain("Espere quem atendeu falar primeiro");
    expect(p).not.toContain("registrar_resultado");
  });

  it("resultado coletado só vale se for um que o CRM conhece", () => {
    expect(resultadoColetado({ resultado: "Pediu_Humano", observacao: "quinta de manhã" })).toEqual({ resultado: "pediu_humano", observacao: "quinta de manhã" });
    expect(resultadoColetado({ resultado: "agendou", observacao: null })).toBeNull();
    expect(resultadoColetado({})).toBeNull();
  });

  it("turnos da conversa viram a transcrição do CRM, sem fala vazia", () => {
    const t = turnosDaConversa(
      {
        status: "done",
        transcript: [
          { role: "user", message: "Alô?", time_in_call_secs: 2 },
          { role: "agent", message: " ", time_in_call_secs: 3 },
          { role: "agent", message: "Oi!", time_in_call_secs: 4 },
        ],
        duracaoS: 10,
        custo: 1,
        motivoDoFim: null,
        resumo: null,
        dados: {},
      },
      new Date("2026-11-11T20:00:00Z"),
    );
    expect(t).toEqual([
      { speaker: "customer", text: "Alô?", ts: "2026-11-11T20:00:02.000Z" },
      { speaker: "agent", text: "Oi!", ts: "2026-11-11T20:00:04.000Z" },
    ]);
  });
});

describe("nota da conversa", () => {
  it("vale de 0 a 10; fora da régua ou vazia fica de fora", () => {
    expect(avaliacaoDaConversa({ nota: "8", ponto_forte: "Escutou.", ponto_fraco: " Falou demais. " })).toEqual({
      nota: 8,
      ponto_forte: "Escutou.",
      ponto_fraco: "Falou demais.",
    });
    expect(avaliacaoDaConversa({ nota: "11" }).nota).toBeNull();
    expect(avaliacaoDaConversa({ nota: "7.5" }).nota).toBeNull();
    expect(avaliacaoDaConversa({ nota: null })).toEqual({ nota: null, ponto_forte: null, ponto_fraco: null });
    expect(avaliacaoDaConversa({ nota: "0" }).nota).toBe(0);
  });
});
