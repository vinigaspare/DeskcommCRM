/**
 * NAUTILUS (6.6): o motivo de uma ligação da IA e o que ela leva para a conversa.
 *
 * Sem isto a IA ligava sem saber para quem nem por quê: a sessão recebia só o
 * prompt do agente de voz, escrito para atender quem liga. A missão é o texto
 * que vai junto, com o nome da pessoa, o negócio e o horário marcado, e a
 * ferramenta `registrar_resultado`, que é por onde a IA diz o que aconteceu.
 *
 * O resultado registrado pela IA decide o que o CRM faz depois
 * (`concluir.ts`): confirmar a agenda, abrir tarefa de retorno para uma pessoa
 * ou anotar que o contato não quer mais ligação.
 */
import { z } from "zod";

export const MOTIVOS_DA_LIGACAO = ["confirmar_agenda", "retomar", "qualificar", "validar_numero", "cobrar", "pesquisa_nps"] as const;
export type MotivoDaLigacao = (typeof MOTIVOS_DA_LIGACAO)[number];

export const ROTULO_DO_MOTIVO: Record<MotivoDaLigacao, string> = {
  confirmar_agenda: "Confirmar o horário marcado",
  retomar: "Retomar a conversa",
  qualificar: "Qualificar o contato",
  validar_numero: "Validar o número",
  cobrar: "Lembrar um pagamento em aberto",
  pesquisa_nps: "Pesquisa de satisfação (NPS)",
};

export const MOTIVOS_DE_NAO_LIGAR = [
  "empresa_suspensa",
  "sem_agente_de_voz",
  "sem_tronco",
  "sem_negocio",
  "sem_contato",
  "contato_marcado_pessoal",
  "contato_bloqueado",
  "recusou_ligacao",
  "contato_sem_telefone",
  "limite_do_dia",
  "pausa_por_resultado",
  "numero_excluido",
  "sem_prova_de_presenca",
] as const;
export type MotivoDeNaoLigar = (typeof MOTIVOS_DE_NAO_LIGAR)[number];

/** A frase de cada recusa, para a ficha e a tela de Chamadas. */
export const MENSAGEM_DE_NAO_LIGAR: Record<MotivoDeNaoLigar, string> = {
  empresa_suspensa: "A empresa está suspensa e não faz ligação.",
  sem_agente_de_voz: "Nenhum agente de voz está ativo. Ative um em IA › Agentes, no canal Voz.",
  sem_tronco: "Falta o tronco de telefonia. Cadastre em Ajustes › Trunk SIP.",
  sem_negocio: "A IA só liga para quem já é negócio da empresa.",
  sem_contato: "O negócio não tem um contato que possa receber ligação.",
  contato_marcado_pessoal: "O contato está marcado como pessoal.",
  contato_bloqueado: "O contato pediu para sair e está bloqueado.",
  recusou_ligacao: "O contato pediu para não receber ligação.",
  contato_sem_telefone: "O contato não tem telefone.",
  limite_do_dia: "A IA já ligou para este contato hoje.",
  numero_excluido: "O número está na lista de exclusão da empresa.",
  pausa_por_resultado: "Numa ligação recente o contato disse que não tem interesse, ou o número estava errado. A IA espera antes de ligar de novo.",
  sem_prova_de_presenca:
    "O contato nasceu de uma ligação recebida e ainda não confirmou o número (não escreveu nem falou numa ligação atendida). A ligação automática espera.",
};

/**
 * Por quantos dias a IA não liga de novo depois de cada resultado (como o
 * bloqueio por qualificação com prazo da 3C). É o padrão: a empresa ajusta em
 * `settings.ligacao_ia.pausa_por_resultado`. "Não ligar mais" não entra aqui:
 * vira recusa de ligação no contato, sem prazo.
 */
export const PAUSA_POR_RESULTADO_DIAS: Partial<Record<string, number>> = {
  sem_interesse: 30,
  numero_errado: 365,
};

/** O que a IA pode registrar na ligação. */
export const RESULTADOS_DA_IA = [
  "confirmou",
  "remarcar",
  "qualificado",
  "sem_interesse",
  "pediu_humano",
  "nao_ligar_mais",
  "numero_confirmado",
  "numero_errado",
  "acordo_fechado",
  "sem_acordo",
  "nps_respondido",
  "outro",
] as const;
export type ResultadoDaIa = (typeof RESULTADOS_DA_IA)[number];

/** O desfecho gravado na ligação: o da IA mais o que acontece sem conversa. */
export const RESULTADOS_DA_LIGACAO = [...RESULTADOS_DA_IA, "nao_atendeu", "recusada", "falhou"] as const;
export type ResultadoDaLigacao = (typeof RESULTADOS_DA_LIGACAO)[number];

export const ROTULO_DO_RESULTADO: Record<ResultadoDaLigacao, string> = {
  confirmou: "Confirmou",
  remarcar: "Quer remarcar",
  qualificado: "Qualificado",
  sem_interesse: "Não tem interesse",
  pediu_humano: "Pediu para falar com uma pessoa",
  nao_ligar_mais: "Pediu para não receber ligação",
  numero_confirmado: "Número confirmado",
  numero_errado: "Número errado",
  acordo_fechado: "Acordo fechado",
  sem_acordo: "Sem acordo",
  nps_respondido: "Respondeu a pesquisa",
  outro: "Conversou",
  nao_atendeu: "Não atendeu",
  recusada: "Não ligou",
  falhou: "Falhou ao ligar",
};

/** Os resultados que pedem uma pessoa da equipe ligando de volta. */
export const RESULTADOS_QUE_PEDEM_RETORNO: readonly ResultadoDaLigacao[] = ["pediu_humano", "remarcar"];

export const REGISTRAR_RESULTADO_TOOL_NAME = "registrar_resultado";

export const argumentosDoResultadoSchema = z.object({
  resultado: z.enum(RESULTADOS_DA_IA),
  observacao: z.string().trim().max(500).optional(),
});
export type ArgumentosDoResultado = z.infer<typeof argumentosDoResultadoSchema>;

/** Argumentos que vêm da OpenAI: texto JSON que pode chegar torto. */
export function lerArgumentosDoResultado(json: string): ArgumentosDoResultado | null {
  try {
    const lido = argumentosDoResultadoSchema.safeParse(JSON.parse(json));
    return lido.success ? lido.data : null;
  } catch {
    return null;
  }
}

/**
 * O que cada resultado quer dizer, para quem tira o resultado da conversa (a
 * ferramenta da ponte própria e a coleta da ElevenLabs). Na ligação de 24/11/2026
 * a pessoa aceitou que a recepção ligasse para marcar e a coleta escolheu
 * "confirmou", que não abre tarefa de retorno.
 */
export const SIGNIFICADO_DOS_RESULTADOS =
  "confirmou: vai comparecer a um horário que já estava marcado (só quando a ligação foi para confirmar esse horário). remarcar: quer trocar um horário que já estava marcado. qualificado: respondeu às perguntas e tem interesse, sem pedir contato da equipe. sem_interesse: não quer seguir. pediu_humano: quer marcar um horário, quer que alguém da equipe ligue ou mande mensagem, ou quer falar com uma pessoa. nao_ligar_mais: pediu para não receber ligação. acordo_fechado: aceitou uma proposta de pagamento. sem_acordo: não aceitou a proposta de pagamento. nps_respondido: respondeu a nota de 0 a 10. numero_confirmado: a pessoa confirmou que o número é dela. numero_errado: o número não é da pessoa. outro: nenhum dos anteriores.";

/** A ferramenta, no formato da sessão em tempo real. */
export const FERRAMENTA_REGISTRAR_RESULTADO = {
  type: "function" as const,
  name: REGISTRAR_RESULTADO_TOOL_NAME,
  description:
    "Registra no CRM o que aconteceu nesta ligação. Chame uma vez, antes de se despedir, com o resultado que melhor descreve a conversa.",
  parameters: {
    type: "object",
    properties: {
      resultado: {
        type: "string",
        enum: [...RESULTADOS_DA_IA],
        description:
          SIGNIFICADO_DOS_RESULTADOS,
      },
      observacao: {
        type: "string",
        description: "Uma frase com o detalhe que a equipe precisa saber (o horário que a pessoa prefere, a dúvida dela).",
      },
    },
    required: ["resultado"],
  },
};

export interface ContextoDaMissao {
  motivo: MotivoDaLigacao;
  empresa: string;
  primeiroNome: string | null;
  negocio: string | null;
  etapa: string | null;
  /** Já escrito no fuso da empresa, como a pessoa leria ("terça, 05/11, às 14:00"). */
  horarioMarcado: string | null;
  observacao: string | null;
}

/**
 * Motivos em que o negócio do CRM é só contexto. Na primeira pesquisa de
 * satisfação real (11/11/2026) a IA leu "Assunto no CRM: pediu informação sobre
 * implante" e explicou o implante antes de fazer a pesquisa.
 */
const MOTIVOS_SEM_ASSUNTO_DE_VENDA: ReadonlySet<MotivoDaLigacao> = new Set(["validar_numero", "cobrar", "pesquisa_nps"]);

const ROTEIRO: Record<MotivoDaLigacao, string> = {
  confirmar_agenda:
    "Você está ligando para confirmar o horário marcado. Diga o dia e a hora e pergunte se a pessoa vai comparecer. Se ela confirmar, registre \"confirmou\". Se quiser outro horário, pergunte qual período ela prefere, diga que alguém da equipe vai retornar para remarcar e registre \"remarcar\" com a preferência na observação. Não marque nem desmarque nada por conta própria.",
  retomar:
    "Você está ligando para retomar uma conversa que parou. Pergunte se a pessoa ainda tem interesse e se surgiu alguma dúvida. Se ela quiser seguir, ofereça que alguém da equipe retorne e registre \"pediu_humano\". Se não quiser, agradeça e registre \"sem_interesse\".",
  cobrar:
    "Você está ligando para lembrar um pagamento em aberto, com educação e sem pressão. Só fale do assunto com o titular: se não for a pessoa, diga que é um assunto pessoal, pergunte o melhor horário para falar com ela e registre \"outro\". Diga o assunto em uma frase e escute. Ofereça só o que está no recado da equipe (parcelas, desconto, datas); nunca prometa nada além disso, nunca ameace e nunca fale em protesto ou negativação. Se a pessoa aceitar uma proposta, repita o valor, as parcelas e a data e registre \"acordo_fechado\" com isso na observação. Se não aceitar, agradeça e registre \"sem_acordo\" com o motivo.",
  pesquisa_nps:
    "Você está ligando para ouvir a opinião da pessoa sobre a empresa. Depois de dizer quem é, vá direto à pesquisa. Pergunte, numa frase, de zero a dez, quanto ela recomendaria a empresa a um amigo. Depois pergunte o principal motivo da nota e escute sem discutir. Agradeça e registre \"nps_respondido\" com a nota e o motivo na observação. Se ela não quiser responder, agradeça e registre \"outro\".",
  validar_numero:
    "Você está ligando só para confirmar se este número é mesmo da pessoa. Cumprimente pelo nome (\"Opa, Fulano, boa tarde, tudo bem?\"). Se ela confirmar que é ela, agradeça numa frase curta, diga que alguém da equipe entra em contato e registre \"numero_confirmado\". Só registre \"numero_errado\" quando ela disser com clareza, depois de você confirmar o nome uma segunda vez, que não é a pessoa e que não a conhece; aí peça desculpas pelo engano. Na dúvida, registre \"outro\" e explique na observação. Não ofereça nada nem faça perguntas além disso: a ligação dura poucos segundos.",
  qualificar:
    "Você está ligando para entender a necessidade da pessoa. Faça no máximo três perguntas curtas, uma de cada vez: o que ela procura, para quando e se é ela quem decide. Só registre \"qualificado\" se ela respondeu de verdade pelo menos o que procura e mostrou interesse; ponha as respostas na observação. Se ela não respondeu ou as respostas não fizeram sentido, registre \"outro\" e explique na observação.",
};

/**
 * Como falar ao telefone. Saiu da primeira ligação real (10/11/2026): a IA
 * falou por cima do filtro de chamadas do celular, emendou a segunda pergunta
 * sem esperar a primeira resposta e registrou "qualificado" sem resposta
 * nenhuma.
 */
const AO_TELEFONE = [
  "## Como falar ao telefone",
  "Fale uma frase curta por vez e faça uma pergunta por vez. Depois de perguntar, fique em silêncio e espere a resposta. Nunca faça a pergunta seguinte antes de a pessoa responder a anterior.",
  "Cada fala sua tem no máximo duas frases. Se a pessoa pedir uma explicação, dê a parte principal e pergunte se ela quer saber mais.",
  "Não insista. Ofereça o próximo passo uma vez, depois de entender o que a pessoa precisa. Se ela pedir uma explicação ou disser que quer pensar, responda e não repita a oferta; volte a ela só se a pessoa mostrar interesse.",
  "Não anuncie o que vai fazer no sistema (\"vou registrar\", \"vou encerrar a ligação\"): só se despeça.",
  "Sobre a empresa, diga só o que está nas suas instruções ou na base de conhecimento. Não elogie o serviço com palavras que ninguém te deu, como \"alta qualidade\" ou \"muito seguro\".",
  "Apresente-se uma vez só na ligação. Se a pessoa disser alô depois que você já se apresentou, cumprimente de volta pelo nome e siga a conversa, sem repetir quem você é.",
  "Se a pessoa ficar calada, pergunte uma vez se ela está te ouvindo. Não siga o roteiro sem a resposta dela.",
  "Se o que você ouviu estiver cortado, sem sentido ou fora do assunto, peça para a pessoa repetir. Não invente o que ela disse.",
  "Se quem atender for um assistente automático do celular pedindo seu nome e o motivo da ligação, responda numa frase só com seu nome, a empresa e o motivo, e espere em silêncio a pessoa atender.",
  "Se cair na caixa postal ou numa gravação, não deixe recado: registre \"outro\" com a observação \"caixa postal\" e encerre.",
];

/**
 * Como falar ao telefone quando a conversa é da ElevenLabs Agents. Saiu das
 * ligações de teste de 11/11/2026: escrito como gente da recepção, e não como
 * regra, porque a lista de regras deixava a fala robótica. O começo e o fim
 * também mudam: lá a IA espera quem atendeu falar e desliga sozinha, e o
 * resultado é tirado da conversa depois, sem ferramenta.
 */
const FALA_HUMANA = [
  "## Seu jeito de falar",
  "Fale como uma pessoa simpática da recepção falaria ao telefone, em português do Brasil do dia a dia: \"tá\", \"pra\", \"a gente\", \"beleza\", \"entendi\", \"imagina\". Frases curtas, uma ideia por vez.",
  "Reaja ao que a pessoa disse antes de seguir. Se ela contar um problema, mostre que se importa.",
  "Fale no máximo duas frases e devolva a vez. Uma pergunta por vez, e espere a resposta.",
  "Varie as palavras. Use o nome da pessoa no começo e talvez mais uma vez, não em toda fala.",
  "Nada de frase de manual: nunca diga \"Anotado\", \"Obrigado por responder\", \"Fico à disposição\" ou \"Posso ajudar em algo mais?\".",
  "Números e horários por extenso, como se fala.",
  "Se não entendeu, peça de um jeito natural (\"Desculpa, cortou um pouquinho aqui, pode repetir?\"). Não invente o que a pessoa disse.",
  "Se perguntarem se você é robô ou pessoa, diga a verdade com leveza: você é o assistente virtual da empresa.",
  "Não insista. Ofereça o próximo passo uma vez; se a pessoa quiser pensar, tudo bem.",
  "Sobre a empresa, diga só o que está nas suas instruções. Nunca invente promoção, prazo, material ou garantia.",
  "Nunca anuncie o que vai fazer no sistema (\"vou registrar\", \"vou encerrar a ligação\").",
  "",
  "## Começo e fim da ligação",
  "Espere quem atendeu falar primeiro. Se for uma pessoa, cumprimente de um jeito leve e confirme pelo nome se é quem você procura. Depois do sim, diga em uma frase quem é e por que está ligando.",
  "Se for o assistente automático do celular pedindo nome e motivo, responda numa frase só com quem é, a empresa e o motivo, e fique em silêncio até a pessoa atender.",
  "Se ouvir \"aguarde\" ou \"permaneça na linha\", fique calado só até alguém voltar a falar. Quando a pessoa disser \"alô\", mesmo que na mesma fala do aviso do celular, responda na hora e confirme pelo nome se é quem você procura. Nunca deixe um \"alô\" sem resposta.",
  "Caixa postal, gravação ou \"a pessoa não está disponível\": não deixe recado e encerre na hora.",
  "Despeça-se uma vez só, de um jeito caloroso e curto, e logo depois encerre a ligação, sem esperar resposta.",
];

/**
 * Confirmar com quem a IA fala. Saiu da ligação de 24/11/2026: a transcrição ao
 * vivo inventou o nome "Claudio" e trocou "Não, eu sou o Vinícius" por "não sou
 * o Vinicius". A IA passou a chamar a pessoa de Claudio e registrou número
 * errado, o que pausa o contato por um ano.
 */
export function confirmarQuemAtendeu(primeiroNome: string | null): string[] {
  if (!primeiroNome) {
    return [
      "## Com quem você está falando",
      "Você não sabe o nome da pessoa. Antes de dizer o motivo, pergunte com leveza com quem está falando.",
      "O que você ouve passa por uma transcrição automática que às vezes erra nomes e troca palavras. Se a resposta parecer estranha, peça para repetir.",
    ];
  }
  const n = primeiroNome;
  return [
    "## Com quem você está falando",
    `Antes de dizer o motivo, confirme que está falando com ${n}, de um jeito leve: \"Oi, falo com ${n}?\". Siga o roteiro só depois do sim.`,
    `O que você ouve passa por uma transcrição automática que às vezes erra nomes e troca palavras. Se ouvir um nome diferente de ${n}, não chame a pessoa por esse nome nem conclua que é outra pessoa: pergunte de novo se fala com ${n}.`,
    `Uma resposta que mistura não e sim (\"não, sou eu\", \"não, sou o ${n}\", \"sou a ${n}\") quer dizer que é a pessoa. Na dúvida, pergunte uma vez só: \"Só pra confirmar, é ${n}?\".`,
    `Só conclua que não é a pessoa quando, depois dessa confirmação, ela disser com clareza que não é ${n}. Aí peça desculpas e encerre.`,
  ];
}

/**
 * O texto que vai depois do prompt do agente. Escrito para ser lido por um
 * modelo de voz: frases curtas, uma instrução por linha. `fala: "elevenlabs"`
 * troca o jeito de falar e tira a ferramenta de registro (lá o resultado sai
 * da conversa, depois).
 */
export function instrucoesDaMissao(ctx: ContextoDaMissao, opcoes: { fala?: "tempo_real" | "elevenlabs" } = {}): string {
  const elevenlabs = opcoes.fala === "elevenlabs";
  const linhas = [
    "",
    "",
    "## Esta ligação foi feita por você",
    `Você ligou em nome de ${ctx.empresa}${ctx.primeiroNome ? ` para ${ctx.primeiroNome}` : ""}.`,
  ];
  if (!elevenlabs) {
    linhas.push("Quando a pessoa atender, cumprimente, diga seu nome, que é assistente virtual da empresa, e o motivo da ligação em uma frase.");
  }
  if (ctx.negocio) {
    const assunto = `${ctx.negocio}${ctx.etapa ? ` (etapa ${ctx.etapa})` : ""}`;
    linhas.push(
      MOTIVOS_SEM_ASSUNTO_DE_VENDA.has(ctx.motivo)
        ? `Contexto do CRM, só para você saber quem é a pessoa: ${assunto}. Não puxe este assunto nem ofereça nada: a ligação é só para o que está em "O que fazer nesta ligação".`
        : `Assunto no CRM: ${assunto}.`,
    );
  }
  if (ctx.horarioMarcado) linhas.push(`Horário marcado: ${ctx.horarioMarcado}.`);
  if (ctx.observacao) linhas.push(`Recado da equipe: ${ctx.observacao}`);
  linhas.push(
    "",
    ...(elevenlabs ? FALA_HUMANA : AO_TELEFONE),
    "",
    ...confirmarQuemAtendeu(ctx.primeiroNome),
    "",
    "## O que fazer nesta ligação",
    ROTEIRO[ctx.motivo],
    "Se a pessoa pedir para falar com alguém da equipe, diga que uma pessoa vai ligar de volta e registre \"pediu_humano\".",
    "Se a pessoa disser que não quer receber ligação, peça desculpas, diga que não vai mais ligar e registre \"nao_ligar_mais\".",
    "Se, depois de confirmar o nome, não for a pessoa certa, peça desculpas, registre \"outro\" com essa observação e encerre.",
    elevenlabs
      ? "O resultado é anotado a partir da conversa, depois que ela acaba: não fale sobre isso. Seja breve: a ligação deve durar poucos minutos."
      : `Antes de se despedir, chame "${REGISTRAR_RESULTADO_TOOL_NAME}" uma vez. Seja breve: a ligação deve durar poucos minutos.`,
  );
  return linhas.join("\n");
}

/** Metadado da ligação da IA, em `voice_calls.metadata.ligacao_ia`. Lido só por este schema. */
export const metadadoDaLigacaoIaSchema = z.object({
  motivo: z.enum(MOTIVOS_DA_LIGACAO),
  agendada_para: z.string(),
  pedida_em: z.string(),
  pedida_por: z.object({ tipo: z.enum(["usuario", "automacao", "recuperacao", "campanha"]), id: z.string().nullable() }),
  appointment_id: z.string().uuid().nullable().default(null),
  observacao: z.string().nullable().default(null),
  resultado: z.enum(RESULTADOS_DA_LIGACAO).nullable().default(null),
  resumo: z.string().nullable().default(null),
  motivo_da_recusa: z.string().nullable().default(null),
  concluida_em: z.string().nullable().default(null),
  tarefa_id: z.string().nullable().default(null),
});
export type MetadadoDaLigacaoIa = z.infer<typeof metadadoDaLigacaoIaSchema>;

export function lerMetadadoDaLigacaoIa(metadata: unknown): MetadadoDaLigacaoIa | null {
  const bruto = (metadata as { ligacao_ia?: unknown } | null)?.ligacao_ia;
  if (!bruto) return null;
  const lido = metadadoDaLigacaoIaSchema.safeParse(bruto);
  return lido.success ? lido.data : null;
}
