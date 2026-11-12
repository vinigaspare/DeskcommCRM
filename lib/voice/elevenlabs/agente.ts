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
import { RESULTADOS_DA_IA, instrucoesDaMissao, type ContextoDaMissao } from "@/lib/voice/ligacao-ia/missao";

export const VOZ_PADRAO = "4J31DrhygVjvFsoj7BsM";
export const MODELO_DE_VOZ_PADRAO = "eleven_v3_conversational";
export const LLM_PADRAO = "claude-haiku-5-5";

/**
 * Quando a configuração montada aqui muda (o resultado a coletar, as
 * ferramentas, o modelo de voz), a data sobe: o cron reenvia o agente das
 * empresas sincronizadas antes dela. Sem isto, a ElevenLabs seguia com a lista
 * antiga de resultados e a validação de número voltava "confirmou" (prova de
 * 11/11/2026).
 */
export const CONFIGURACAO_DO_AGENTE_MUDOU_EM = "2026-11-11T21:10:00.000Z";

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
        conversation_config_override: { agent: { prompt: { prompt: true } } },
      },
      data_collection: {
        resultado: {
          type: "string",
          enum: [...RESULTADOS_DA_IA],
          description: `O resultado da ligação, exatamente um destes valores: ${RESULTADOS_DA_IA.join(", ")}. Use o que a missão manda registrar; "outro" quando nenhum servir.`,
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
