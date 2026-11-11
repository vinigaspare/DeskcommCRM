/**
 * NAUTILUS (6.6): ler a lista colada da planilha, sem banco: a tela usa para
 * mostrar quantos contatos entram antes de criar a campanha.
 */

export interface LinhaColada {
  nome: string;
  telefone: string;
}

/** "(54) 99999-0000" → "+5554999990000". Sem DDI, assume o Brasil. */
export function telefoneDaLinha(bruto: string): string | null {
  const d = bruto.replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `+55${d}`;
  if (d.length >= 12 && d.length <= 15) return `+${d}`;
  return null;
}

/** Texto colado da planilha: uma linha por contato, nome e telefone separados por `;`, tab ou vírgula. */
export function lerListaColada(texto: string): LinhaColada[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const partes = l.split(/[;\t]|,(?=\s*\+?\d)/).map((p) => p.trim());
      const telefone = [...partes].reverse().find((p) => /\d{8,}/.test(p.replace(/\D/g, ""))) ?? "";
      const nome = partes.filter((p) => p !== telefone).join(" ").trim();
      return { nome, telefone };
    })
    .filter((l) => !/^nome$/i.test(l.nome) && l.telefone !== "");
}

