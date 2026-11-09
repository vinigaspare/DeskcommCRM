/**
 * O TURNO DO VISITANTE DO CHAT DO SITE SEM PROVA DE POSSE (migration 9949).
 *
 * O formulário do chat do site não prova a posse do telefone nem do e-mail. Quando
 * o visitante chega a uma ficha que já existia, a conversa segue ligada a ela (a
 * equipe vê tudo junto), mas a IA o atende como a um visitante novo: sem a
 * memória da ficha. Este arquivo desliga as ferramentas do motor que leem ou
 * gravam essa memória; o contexto é cortado em `getLeadContext`, e as ferramentas
 * do catálogo em `pickToolsFromMcp`.
 */
import type { ToolSet } from 'ai';

/** As ferramentas do motor que leem ou gravam a memória da ficha. */
export const FERRAMENTAS_DA_MEMORIA_DA_FICHA = ['get_lead_note', 'save_lead_note', 'update_lead_state'] as const;

const RESPOSTA = {
  ok: false,
  error: {
    code: 'indisponivel_nesta_conversa',
    message:
      'nesta conversa não há memória do contato para ler nem para gravar — atenda como a um visitante novo e siga a conversa.',
  },
} as const;

/**
 * Troca o `execute` das ferramentas da memória da ficha por uma resposta de
 * ensino. A ferramenta continua com o nome: o prompt pode citá-la, e chamar uma
 * ferramenta que não existe derruba a rodada em vez de ensinar.
 */
export function desligarMemoriaDaFicha(tools: ToolSet): void {
  for (const nome of FERRAMENTAS_DA_MEMORIA_DA_FICHA) {
    const atual = tools[nome];
    if (!atual) continue;
    tools[nome] = { ...atual, execute: async () => RESPOSTA } as ToolSet[string];
  }
}
