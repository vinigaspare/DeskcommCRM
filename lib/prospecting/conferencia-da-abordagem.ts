/**
 * A CONFERÊNCIA da abordagem fria, antes do envio.
 *
 * Na prospecção fria o texto é gerado no envio, e parte do que o modelo lê
 * (nome, ramo, o resumo do site do candidato) foi publicada por terceiros. A
 * cerca com nonce no prompt diminui o alcance de um texto hostil, mas não prova
 * nada sobre a saída. Esta conferência olha a SAÍDA, sem modelo e sem rede, e
 * recusa três coisas:
 *
 *  1. endereço web fora dos domínios que a empresa configurou (prompt do agente,
 *     instrução e qualificação da campanha, voz do vendedor, política de
 *     privacidade) e do site do próprio candidato;
 *  2. trecho longo copiado do prompt do agente ou da instrução do operador
 *     (`TRECHO_LONGO_EM_PALAVRAS` palavras seguidas iguais), que é configuração
 *     da empresa saindo para um desconhecido;
 *  3. texto maior que `TAMANHO_MAXIMO_DA_ABORDAGEM`, quando o prompt pede no
 *     máximo três frases.
 *
 * Recusado, o candidato vai para "falhou" com o motivo, e a campanha segue
 * (decisão do dono do produto). Pura de propósito: o teste mede a regra sem
 * banco nem provedor.
 */

/** Uma mensagem de WhatsApp inteira: o mesmo teto da prévia guardada. */
export const TAMANHO_MAXIMO_DA_ABORDAGEM = 1200;

/** Quantas palavras seguidas iguais ao prompt ou à instrução já são cópia. */
export const TRECHO_LONGO_EM_PALAVRAS = 12;

export interface ContextoDaConferencia {
  /** Prompt do agente publicado que escreveu a mensagem. */
  promptDoAgente: string;
  /** Textos escritos pelo operador da campanha (instrução, qualificação). */
  instrucoesDoOperador: string[];
  /** Outros textos configurados pela empresa, de onde saem domínios permitidos. */
  textosDaEmpresa: string[];
  /** Endereços conhecidos da empresa (ex.: política de privacidade). */
  enderecosDaEmpresa: Array<string | null | undefined>;
  /** Site do candidato, como gravado (o informado e o final do redirecionamento). */
  sitesDoCandidato: Array<string | null | undefined>;
}

export type ResultadoDaConferencia = { ok: true } | { ok: false; motivo: string };

const TLDS_GENERICOS = new Set([
  "com", "net", "org", "info", "biz", "io", "app", "dev", "site", "online", "store", "shop",
  "xyz", "link", "click", "top", "live", "tech", "digital", "agency", "blog", "club", "page",
  "website", "space", "world", "email", "pro", "vip", "art", "design", "media", "news",
]);

/** `https://…`, `www.…` e domínio solto (`exemplo.com.br/x`). */
const URL_COM_ESQUEMA = /\bhttps?:\/\/[^\s<>"'()]+/gi;
const DOMINIO_SOLTO =
  /(?<![@\w.-])(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{2,5})?(?:\/[^\s<>"'()]*)?/gi;

function hostDe(endereco: string): string | null {
  const bruto = endereco.trim();
  if (!bruto) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(bruto) ? bruto : `http://${bruto}`);
    return url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return null;
  }
}

function pareceDominio(host: string): boolean {
  const partes = host.split(".");
  const tld = partes[partes.length - 1] ?? "";
  if (partes.length < 2 || !/^[a-z]{2,24}$/.test(tld)) return false;
  return tld.length === 2 || TLDS_GENERICOS.has(tld);
}

/** Todos os hosts de endereço web citados num texto. */
export function hostsCitados(texto: string): string[] {
  const hosts = new Set<string>();
  for (const m of texto.matchAll(URL_COM_ESQUEMA)) {
    const h = hostDe(m[0]);
    if (h) hosts.add(h);
  }
  const semEsquema = texto.replace(URL_COM_ESQUEMA, " ");
  for (const m of semEsquema.matchAll(DOMINIO_SOLTO)) {
    // "ok.Me avisa": ponto sem espaço antes de palavra capitalizada é fim de
    // frase, não domínio. Domínio em caixa alta inteira continua contando.
    const tldBruto = m[0].split(/[/:]/)[0]!.split(".").pop() ?? "";
    if (/^[A-Z][a-z]+$/.test(tldBruto)) continue;
    const h = hostDe(m[0]);
    if (h && pareceDominio(h)) hosts.add(h);
  }
  return [...hosts];
}

function hostPermitido(host: string, permitidos: Set<string>): boolean {
  for (const p of permitidos) {
    if (host === p || host.endsWith(`.${p}`)) return true;
  }
  return false;
}

function palavras(texto: string): string[] {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** O texto repete `n` palavras seguidas de alguma fonte? */
export function repeteTrechoLongo(texto: string, fontes: string[], n = TRECHO_LONGO_EM_PALAVRAS): boolean {
  const saida = palavras(texto);
  if (saida.length < n) return false;
  const janelas = new Set<string>();
  for (const fonte of fontes) {
    const p = palavras(fonte);
    for (let i = 0; i + n <= p.length; i++) janelas.add(p.slice(i, i + n).join(" "));
  }
  if (janelas.size === 0) return false;
  for (let i = 0; i + n <= saida.length; i++) {
    if (janelas.has(saida.slice(i, i + n).join(" "))) return true;
  }
  return false;
}

export function conferirAbordagemFria(texto: string, ctx: ContextoDaConferencia): ResultadoDaConferencia {
  if (texto.length > TAMANHO_MAXIMO_DA_ABORDAGEM) {
    return {
      ok: false,
      motivo: `o texto gerado passou de ${TAMANHO_MAXIMO_DA_ABORDAGEM} caracteres`,
    };
  }

  const permitidos = new Set<string>();
  for (const t of [ctx.promptDoAgente, ...ctx.instrucoesDoOperador, ...ctx.textosDaEmpresa]) {
    for (const h of hostsCitados(t)) permitidos.add(h);
  }
  for (const e of [...ctx.enderecosDaEmpresa, ...ctx.sitesDoCandidato]) {
    const h = e ? hostDe(e) : null;
    if (h) permitidos.add(h);
  }
  const fora = hostsCitados(texto).filter((h) => !hostPermitido(h, permitidos));
  if (fora.length > 0) {
    return {
      ok: false,
      motivo: "o texto gerado cita endereço web fora do domínio da empresa e do site do candidato",
    };
  }

  if (repeteTrechoLongo(texto, [ctx.promptDoAgente, ...ctx.instrucoesDoOperador])) {
    return {
      ok: false,
      motivo: "o texto gerado repete um trecho longo do prompt do agente ou da instrução da campanha",
    };
  }

  return { ok: true };
}
