/**
 * NAUTILUS (6.6, parte 1): o agente da ElevenLabs montado a partir do agente de
 * voz do CRM.
 *
 * O agente guarda o que vale para toda ligação (o prompt do agente, a voz, o
 * modelo, as ferramentas de desligar e de caixa postal, os dados a tirar da
 * conversa). O que muda de ligação para ligação (a missão: para quem, por quê,
 * o horário marcado, o recado) vai no pedido, sobrescrevendo o prompt. Por isso
 * o agente libera a troca do prompt e de mais nada.
 *
 * O que funcionou nas ligações de teste de 11/11/2026 virou padrão aqui: espera
 * quem atendeu falar (sem fala de abertura), desligar sem poder ser
 * interrompido (senão entra em laço de despedida) e o modelo de voz de conversa.
 */
import { RESULTADOS_DA_IA, SIGNIFICADO_DOS_RESULTADOS, instrucoesDaMissao, type ContextoDaMissao } from "@/lib/voice/ligacao-ia/missao";

export const VOZ_PADRAO = "4J31DrhygVjvFsoj7BsM";
export const MODELO_DE_VOZ_PADRAO = "eleven_v3_conversational";
export const LLM_PADRAO = "claude-haiku-5-5";
/**
 * Transcrição ao vivo. A `scribe_realtime` (padrão da ElevenLabs até aqui) perdeu
 * "Isso, é ele" duas vezes na ligação de 24/11/2026 e trocou \"Nota 10\" por
 * \"Notaba\" na de 11/11; a gravação tinha as falas claras.
 */
export const TRANSCRICAO_PADRAO = "scribe_v3_live";

/**
 * Quando a configuração montada aqui muda (o resultado a coletar, as
 * ferramentas, o modelo de voz), a data sobe: o cron reenvia o agente das
 * empresas sincronizadas antes dela. Sem isto, a ElevenLabs seguia com a lista
 * antiga de resultados e a validação de número voltava "confirmou" (prova de
 * 11/11/2026). Em 24/11/2026 subiu com a regra do "numero_errado" e a
 * transcrição nova.
 */
export const CONFIGURACAO_DO_AGENTE_MUDOU_EM = "2026-11-24T18:00:00.000Z";

export interface AgenteDeVozParaElevenLabs {
  nome: string;
  systemPrompt: string;
  voz?: string | null;
  modeloDeVoz?: string | null;
  llm?: string | null;
  duracaoMaximaS?: number | null;
}

export function configuracaoDoAgente(agente: AgenteDeVozParaElevenLabs) {
  return {
    name: agente.nome,
    conversation_config: {
      agent: {
        first_message: "",
        language: "pt",
        prompt: {
          prompt: agente.systemPrompt,
          llm: agente.llm || LLM_PADRAO,
          temperature: 0.6,
          // Sem raciocínio antes de falar: em 24/11/2026 o modelo gastou tokens de
          // raciocínio e a resposta levou até 1,6 s só no modelo.
          reasoning_effort: "none",
          thinking_budget: 0,
          built_in_tools: {
            end_call: {
              name: "end_call",
              description: "",
              params: { system_tool_type: "end_call" },
              disable_interruptions: true,
            },
            voicemail_detection: {
              name: "voicemail_detection",
              description: "",
              params: { system_tool_type: "voicemail_detection", voicemail_message: "" },
            },
          },
        },
      },
      asr: { provider: TRANSCRICAO_PADRAO, quality: "high", keywords: [] },
      // Ligação de 24/11/2026: fala curta que o ouvido ao vivo não pegou é
      // transcrita de novo; o turno no padrão esperou 1,7 a 5,4 s de silêncio antes
      // de a IA responder, por isso o turno ansioso e a resposta antecipada.
      turn: { retranscribe_on_turn_timeout: true, turn_eagerness: "eager", speculative_turn: true },
      tts: {
        voice_id: agente.voz || VOZ_PADRAO,
        model_id: agente.modeloDeVoz || MODELO_DE_VOZ_PADRAO,
        stability: 0.5,
        similarity_boost: 0.8,
      },
      conversation: agente.duracaoMaximaS ? { max_duration_seconds: agente.duracaoMaximaS } : undefined,
    },
    platform_settings: {
      overrides: {
        conversation_config_override: { agent: { prompt: { prompt: true } }, asr: { keywords: true } },
      },
      data_collection: {
        resultado: {
          type: "string",
          enum: [...RESULTADOS_DA_IA],
          description: `O resultado da ligação, exatamente um destes valores: ${RESULTADOS_DA_IA.join(", ")}. Use o que a missão manda registrar; "outro" quando nenhum servir. ${SIGNIFICADO_DOS_RESULTADOS} "numero_errado" só quando a pessoa negou com clareza, depois de a IA confirmar o nome uma segunda vez, que é a pessoa procurada; se a conversa for contraditória (\"não, sou eu\") ou a IA encerrou sem confirmar, use "outro".`,
        },
        resumo: {
          type: "string",
          description: "Resumo da ligação em português do Brasil, em até três frases: quem atendeu, o que a pessoa disse e o que ficou combinado.",
        },
        nota_nps: {
          type: "integer",
          description: "Só na pesquisa de satisfação: a nota de 0 a 10 que a pessoa deu à pergunta de quanto recomendaria a empresa. Sem resposta, deixe vazio.",
        },
        nota: {
          type: "integer",
          description:
            "Nota de 0 a 10 para como a IA conduziu esta ligação: falou como gente, escutou, respeitou o não, cumpriu o motivo sem insistir e sem inventar. 10 é impecável. Sem conversa com a pessoa, deixe vazio.",
        },
        ponto_forte: {
          type: "string",
          description: "Uma frase em português: o que a IA fez bem nesta ligação.",
        },
        ponto_fraco: {
          type: "string",
          description: "Uma frase em português: o que a IA deveria ter feito melhor nesta ligação. Sempre aponte uma coisa, mesmo pequena (ritmo, uma frase longa, uma pergunta que faltou); nunca diga que não há.",
        },
        observacao: {
          type: "string",
          description: "Uma frase com o detalhe que a equipe precisa saber (o dia e o período que a pessoa prefere, a dúvida dela, por que não quis seguir).",
        },
      },
    },
  };
}

/** O prompt desta ligação: o do agente mais a missão, no jeito de falar da ElevenLabs. */
export function promptDaLigacao(systemPrompt: string, ctx: ContextoDaMissao): string {
  return systemPrompt + instrucoesDaMissao(ctx, { fala: "elevenlabs" });
}

/** O resultado coletado pela ElevenLabs, só se for um dos que o CRM conhece. */
export function resultadoColetado(dados: Record<string, string | null>): { resultado: (typeof RESULTADOS_DA_IA)[number]; observacao?: string } | null {
  const bruto = (dados.resultado ?? "").trim().toLowerCase().replace(/["'.]/g, "");
  const resultado = (RESULTADOS_DA_IA as readonly string[]).find((r) => r === bruto);
  if (!resultado) return null;
  const observacao = (dados.observacao ?? "").trim().slice(0, 500);
  return { resultado: resultado as (typeof RESULTADOS_DA_IA)[number], ...(observacao ? { observacao } : {}) };
}
