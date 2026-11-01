/**
 * NAUTILUS: montar o agente em passos (repaginação, Etapa 9).
 *
 * Na interface nova o "Novo agente" pergunta uma coisa de cada vez: o que o
 * negócio faz, o que o agente pode e não pode, onde ele atende. Os dois últimos
 * passos (testar conversando e ligar) acontecem na página do agente, porque o
 * teste precisa do agente gravado. O formulário é o mesmo da edição; aqui ficam
 * só a ordem e qual erro de validação pertence a qual passo.
 */
export const PASSOS_DO_AGENTE = ["negocio", "pode", "onde", "testar", "ligar"] as const;
export type PassoDoAgente = (typeof PASSOS_DO_AGENTE)[number];

/** Os passos que o formulário de criação mostra; os outros vêm depois de criar. */
export const PASSOS_DO_FORMULARIO = ["negocio", "pode", "onde"] as const satisfies readonly PassoDoAgente[];
export type PassoDoFormulario = (typeof PASSOS_DO_FORMULARIO)[number];

export const ROTULO_DO_PASSO_DO_AGENTE: Record<PassoDoAgente, string> = {
  negocio: "O negócio",
  pode: "O que pode fazer",
  onde: "Onde atende",
  testar: "Testar",
  ligar: "Ligar",
};

/** Em que passo mora cada campo que a validação do formulário pode recusar. */
const PASSO_DO_CAMPO: Record<string, PassoDoFormulario> = {
  name: "negocio",
  priority: "negocio",
  system_prompt: "negocio",
  split_max_chars: "negocio",
  tool_ids: "pode",
  model: "onde",
  credential_id: "onde",
};

/** O passo do campo; campo que ninguém mapeou cai no último passo do formulário, para nunca travar escondido. */
export function passoDoCampo(campo: string): PassoDoFormulario {
  return PASSO_DO_CAMPO[campo] ?? "onde";
}

/** As mensagens de erro do passo, na ordem em que a validação as deu. */
export function errosDoPasso(passo: PassoDoFormulario, erros: Readonly<Record<string, string>>): string[] {
  return Object.entries(erros)
    .filter(([campo]) => passoDoCampo(campo) === passo)
    .map(([, mensagem]) => mensagem);
}

/** O primeiro passo do formulário que ainda tem erro, ou null. */
export function primeiroPassoComErro(erros: Readonly<Record<string, string>>): PassoDoFormulario | null {
  return PASSOS_DO_FORMULARIO.find((p) => errosDoPasso(p, erros).length > 0) ?? null;
}
