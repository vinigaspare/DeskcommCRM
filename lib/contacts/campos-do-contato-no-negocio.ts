/**
 * OS CAMPOS DO CONTATO DENTRO DO CARD DO NEGÓCIO — a escolha do que aparece.
 *
 * O campo de escopo `contato` (#2791) é declarado no funil PADRÃO e o valor
 * mora em `contacts.custom_fields`. Até aqui ele só aparecia na ficha do
 * contato: quem vinha do GoHighLevel, onde a oportunidade mostra os campos do
 * contato ali mesmo, abria o card e achava que os campos tinham sumido.
 *
 * Com 80 campos (UTMs, publicação, formação, Quiz, observações…) mostrar todos
 * soterra o card. A régua é: os PREENCHIDOS aparecem; os vazios ficam atrás de
 * um botão. Este módulo é essa régua, pura, para a tela e o teste lerem a mesma.
 */
import { camposVisiveis } from "@/lib/schemas/mostrar-quando";

/**
 * O valor conta como preenchido?
 *
 * Vazio é o que a tela desenharia em branco: ausente, `null`, texto só com
 * espaço e lista vazia. `false` e `0` são PREENCHIDOS: um "Não" gravado num
 * campo sim/não e um zero gravado num número são resposta, não ausência dela.
 */
export function campoPreenchido(valor: unknown): boolean {
  if (valor === null || valor === undefined) return false;
  if (typeof valor === "string") return valor.trim() !== "";
  if (Array.isArray(valor)) return valor.length > 0;
  return true;
}

interface CampoComChave {
  key: string;
  mostrar_quando?: unknown;
}

export interface CamposParaMostrar<T> {
  /** Os campos que a tela desenha agora, na ordem em que o funil os declara. */
  campos: T[];
  /** Quantos campos visíveis estão vazios — o número do botão "Mostrar vazios". */
  vazios: number;
}

/**
 * Quais campos do contato o card desenha.
 *
 * - A condição `mostrar_quando` (#2728) é julgada sobre a lista INTEIRA, antes
 *   do corte dos vazios: cortar antes deixaria o dependente sem o campo que
 *   manda nele, e a régua de `camposVisiveis` lê "quem manda sumiu" como
 *   "mostrar" — um campo escondido apareceria só porque o que manda estava vazio.
 * - "Preenchido" é julgado sobre o valor GRAVADO, não sobre o rascunho: quem
 *   apaga um campo no meio da edição não pode vê-lo sumir da tela antes de
 *   salvar. O campo que a pessoa TOCOU também fica, para o que ela acabou de
 *   preencher não desaparecer ao esconder os vazios.
 * - A ordem é a da declaração no funil, sempre.
 */
export function camposDoContatoParaMostrar<T extends CampoComChave>(
  definicoes: readonly T[],
  gravados: Record<string, unknown>,
  rascunho: Record<string, unknown>,
  tocados: ReadonlySet<string>,
  mostrarVazios: boolean,
): CamposParaMostrar<T> {
  const visiveis = camposVisiveis(definicoes, rascunho);
  const ficam = (campo: T) => campoPreenchido(gravados[campo.key]) || tocados.has(campo.key);
  const preenchidos = visiveis.filter(ficam);
  return {
    campos: mostrarVazios ? visiveis : preenchidos,
    vazios: visiveis.length - preenchidos.length,
  };
}
