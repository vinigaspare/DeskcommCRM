/**
 * NAUTILUS: a saudação do Início ("Bom dia", "Boa tarde", "Boa noite"), pela hora
 * no fuso da empresa.
 *
 * Mora num arquivo próprio, sem nada de servidor por perto: o cabeçalho da casca
 * (`CabecalhoDoGrupo`) é componente de cliente e desenha a saudação acima do
 * título da área Início.
 */
import { isoLocalComOffset } from "@/lib/tempo/agora";

export type Saudacao = "Bom dia" | "Boa tarde" | "Boa noite";

export function saudacao(agora: Date, fuso: string): Saudacao {
  const hora = Number(isoLocalComOffset(agora, fuso).slice(11, 13));
  if (hora >= 5 && hora < 12) return "Bom dia";
  if (hora >= 12 && hora < 18) return "Boa tarde";
  return "Boa noite";
}

/** "Boa tarde, Marina". Sem nome, só a saudação. */
export function saudacaoComNome(texto: string, nomeCompleto: string | null | undefined): string {
  const primeiroNome = (nomeCompleto ?? "").trim().split(/\s+/)[0] ?? "";
  return primeiroNome ? `${texto}, ${primeiroNome}` : texto;
}

/** "sábado, 14 de novembro", no idioma e no fuso pedidos. */
export function dataPorExtenso(agora: Date, tagDoIdioma: string, fuso: string): string {
  return agora.toLocaleDateString(tagDoIdioma, { weekday: "long", day: "numeric", month: "long", timeZone: fuso });
}
