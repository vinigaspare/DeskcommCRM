/**
 * NAUTILUS: O CONTEÚDO DA CAMPANHA DE E-MAIL — do que a pessoa escreveu ao HTML que sai.
 *
 * Dois formatos:
 *
 * - `simples`: o editor do CRM. Texto com uma marcação curta, que a barra de
 *   ferramentas da tela escreve por quem não sabe a sintaxe:
 *     **negrito** · [texto do link](https://…) · ![descrição](https://…/imagem.png)
 *     numa linha sozinha · [[Texto do botão | https://…]] numa linha sozinha.
 *   Parágrafos separados por linha em branco; quebra de linha vira quebra.
 *   Sai num layout de tabela (o que os programas de e-mail entendem), com o nome
 *   da empresa no topo e o rodapé de descadastro.
 * - `html`: o HTML colado de outra ferramenta. Sai como está, com o rodapé de
 *   descadastro inserido antes do `</body>` (ou no fim).
 *
 * As variáveis são as MESMAS da campanha de WhatsApp (`{{primeiro_nome}}`,
 * `{{lead.campo}}`…, `lib/campanhas/renderizador.ts`). No HTML colado o valor
 * entra escapado: um nome com `<` não vira tag.
 *
 * Tudo aqui é puro: sem banco e sem rede, para o teste ver o HTML exato.
 */
import {
  renderizar,
  type ValoresDoDestinatario,
} from "@/lib/campanhas/renderizador";

export const FORMATOS_DE_EMAIL = ["simples", "html"] as const;
export type FormatoDeEmail = (typeof FORMATOS_DE_EMAIL)[number];

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Só endereço http(s) ou mailto entra em link, imagem e botão. */
export function urlSegura(url: string): string | null {
  const u = url.trim();
  if (/^https?:\/\/[^\s<>"']+$/i.test(u) || /^mailto:[^\s<>"']+$/i.test(u)) return u;
  return null;
}

const COR_PADRAO = "#1f6feb";

function corSegura(cor: string | null | undefined): string {
  return cor && /^#[0-9a-f]{6}$/i.test(cor) ? cor : COR_PADRAO;
}

/** Negrito e link dentro de uma linha, sobre texto JÁ escapado. */
function marcacaoDaLinha(escapada: string, cor: string): string {
  return escapada
    .replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+?)\]\(([^)\s]+?)\)/g, (literal, texto: string, url: string) => {
      const segura = urlSegura(url.replaceAll("&amp;", "&"));
      if (!segura) return literal;
      return `<a href="${escaparHtml(segura)}" style="color:${cor};text-decoration:underline">${texto}</a>`;
    });
}

/**
 * A marcação do editor simples em HTML de e-mail. O texto é escapado ANTES de
 * qualquer marcação, então nada que a pessoa digitou vira tag.
 */
export function marcacaoParaHtml(texto: string, opcoes: { cor?: string | null } = {}): string {
  const cor = corSegura(opcoes.cor);
  const blocos = texto.replace(/\r\n/g, "\n").split(/\n\s*\n/);
  const saida: string[] = [];
  for (const bloco of blocos) {
    const linhas = bloco.split("\n").map((l) => l.trim()).filter((l) => l !== "");
    if (linhas.length === 0) continue;
    let paragrafo: string[] = [];
    const fecharParagrafo = () => {
      if (paragrafo.length === 0) return;
      saida.push(
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1f2328">${paragrafo.join("<br>")}</p>`,
      );
      paragrafo = [];
    };
    for (const linha of linhas) {
      const botao = /^\[\[\s*([^|\]]+?)\s*\|\s*([^\]\s]+)\s*\]\]$/.exec(linha);
      const imagem = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(linha);
      if (botao && urlSegura(botao[2]!)) {
        fecharParagrafo();
        const url = escaparHtml(urlSegura(botao[2]!)!);
        saida.push(
          `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-radius:6px;background:${cor}">` +
            `<a href="${url}" style="display:inline-block;padding:12px 22px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none">${escaparHtml(botao[1]!)}</a>` +
            `</td></tr></table>`,
        );
      } else if (imagem && urlSegura(imagem[2]!)) {
        fecharParagrafo();
        saida.push(
          `<img src="${escaparHtml(urlSegura(imagem[2]!)!)}" alt="${escaparHtml(imagem[1]!)}" style="display:block;max-width:100%;height:auto;border:0;margin:0 0 16px">`,
        );
      } else {
        paragrafo.push(marcacaoDaLinha(escaparHtml(linha), cor));
      }
    }
    fecharParagrafo();
  }
  return saida.join("\n");
}

/** A versão só texto do editor simples (o par `text` do e-mail). */
export function marcacaoParaTexto(texto: string): string {
  return texto
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((linha) => {
      const l = linha.trim();
      const botao = /^\[\[\s*([^|\]]+?)\s*\|\s*([^\]\s]+)\s*\]\]$/.exec(l);
      if (botao) return `${botao[1]}: ${botao[2]}`;
      const imagem = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(l);
      if (imagem) return imagem[1] ? `[${imagem[1]}]` : "";
      return l.replace(/\*\*([^*]+?)\*\*/g, "$1").replace(/\[([^\]]+?)\]\(([^)\s]+?)\)/g, "$1 ($2)");
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** O texto de um HTML colado, para a parte só texto do e-mail. */
export function htmlParaTexto(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|table)>/gi, "\n")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface MarcaDoEmail {
  nome: string;
  cor?: string | null;
  logoUrl?: string | null;
}

function rodapeHtml(marca: MarcaDoEmail, linkDescadastro: string): string {
  return (
    `<p style="margin:0;font-size:12px;line-height:1.5;color:#6e7781">` +
    `Você recebeu este e-mail de ${escaparHtml(marca.nome)}. ` +
    `<a href="${escaparHtml(linkDescadastro)}" style="color:#6e7781;text-decoration:underline">Não quero mais receber</a>` +
    `</p>`
  );
}

/** O editor simples dentro do layout: topo com a marca, cartão branco, rodapé. */
export function layoutDoEmail(entrada: {
  corpoHtml: string;
  preCabecalho?: string | null;
  marca: MarcaDoEmail;
  linkDescadastro: string;
}): string {
  const { marca } = entrada;
  const logo = marca.logoUrl ? urlSegura(marca.logoUrl) : null;
  const topo = logo
    ? `<img src="${escaparHtml(logo)}" alt="${escaparHtml(marca.nome)}" style="display:block;max-height:48px;max-width:220px;border:0">`
    : `<span style="font-size:18px;font-weight:700;color:#1f2328">${escaparHtml(marca.nome)}</span>`;
  const pre = entrada.preCabecalho?.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escaparHtml(entrada.preCabecalho.trim())}</div>`
    : "";
  return (
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="margin:0;padding:0;background:#f4f5f7">${pre}` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">` +
    `<tr><td style="padding:0 4px 16px">${topo}</td></tr>` +
    `<tr><td style="background:#ffffff;border-radius:8px;padding:28px 28px 12px;font-family:Arial,Helvetica,sans-serif">${entrada.corpoHtml}</td></tr>` +
    `<tr><td style="padding:16px 4px;font-family:Arial,Helvetica,sans-serif">${rodapeHtml(marca, entrada.linkDescadastro)}</td></tr>` +
    `</table></td></tr></table></body></html>`
  );
}

/** O rodapé de descadastro no HTML colado: antes do `</body>`, ou no fim. */
export function comRodapeNoHtml(html: string, marca: MarcaDoEmail, linkDescadastro: string): string {
  const rodape = `<div style="padding:16px;font-family:Arial,Helvetica,sans-serif;text-align:center">${rodapeHtml(marca, linkDescadastro)}</div>`;
  const fim = html.search(/<\/body\s*>/i);
  return fim >= 0 ? `${html.slice(0, fim)}${rodape}${html.slice(fim)}` : `${html}${rodape}`;
}

/** Os mesmos valores, com todo texto escapado para entrar em HTML. */
function valoresEscapados(v: ValoresDoDestinatario): ValoresDoDestinatario {
  const mapa = (m: ValoresDoDestinatario["lead"]) => {
    if (!m || typeof m !== "object") return m;
    const saida: Record<string, unknown> = {};
    for (const [k, valor] of Object.entries(m)) {
      if (typeof valor === "string") saida[k] = escaparHtml(valor);
      else if (Array.isArray(valor)) saida[k] = valor.map((x) => (typeof x === "string" ? escaparHtml(x) : x));
      else saida[k] = valor;
    }
    return saida as typeof m;
  };
  return { nome: v.nome === null ? null : escaparHtml(v.nome), lead: mapa(v.lead), contato: mapa(v.contato) };
}

export interface CampanhaDeEmail {
  formato: FormatoDeEmail;
  assunto: string;
  preCabecalho?: string | null;
  /** O texto do editor simples (`campaigns.message_body`). */
  texto?: string | null;
  /** O HTML colado (`campaigns.email_html`). */
  html?: string | null;
}

export interface EmailMontado {
  assunto: string;
  html: string;
  texto: string;
  /** Variáveis usadas sem valor para este destinatário. Vazio = pode enviar. */
  faltando: string[];
}

/** O e-mail de UM destinatário, pronto para o Resend. */
export function montarEmail(entrada: {
  campanha: CampanhaDeEmail;
  valores: ValoresDoDestinatario;
  marca: MarcaDoEmail;
  linkDescadastro: string;
  /** Obrigatório: é a renderização final (tira a blindagem das chaves e resolve `{{saudacao}}`). */
  quando: { agora: Date; fuso: string };
}): EmailMontado {
  const { campanha, valores, marca, linkDescadastro, quando } = entrada;
  const assunto = renderizar(campanha.assunto, valores, quando);
  const pre = campanha.preCabecalho ? renderizar(campanha.preCabecalho, valores, quando) : null;
  const faltando = new Set([...assunto.faltando, ...(pre?.faltando ?? [])]);
  const assuntoFinal = assunto.texto.replace(/\s+/g, " ").trim();

  if (campanha.formato === "html") {
    const corpo = renderizar(campanha.html ?? "", valoresEscapados(valores), quando);
    for (const f of corpo.faltando) faltando.add(f);
    const html = comRodapeNoHtml(corpo.texto, marca, linkDescadastro);
    return {
      assunto: assuntoFinal,
      html,
      texto: `${htmlParaTexto(corpo.texto)}\n\n--\nNão quero mais receber: ${linkDescadastro}`,
      faltando: [...faltando],
    };
  }

  const corpo = renderizar(campanha.texto ?? "", valores, quando);
  for (const f of corpo.faltando) faltando.add(f);
  return {
    assunto: assuntoFinal,
    html: layoutDoEmail({
      corpoHtml: marcacaoParaHtml(corpo.texto, { cor: marca.cor }),
      preCabecalho: pre?.texto ?? null,
      marca,
      linkDescadastro,
    }),
    texto: `${marcacaoParaTexto(corpo.texto)}\n\n--\nNão quero mais receber: ${linkDescadastro}`,
    faltando: [...faltando],
  };
}
