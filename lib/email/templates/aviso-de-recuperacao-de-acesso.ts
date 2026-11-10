/**
 * O aviso à dona da conta de que um código de recuperação foi usado: a
 * verificação em duas etapas foi desligada e as sessões abertas foram
 * encerradas (`app/actions/auth/useRecoveryCode.ts`).
 *
 * É a guarda de quem não fez o pedido: o código basta para desligar o segundo
 * fator, e a dona da caixa é a única que pode dizer "não fui eu". O texto diz
 * QUANDO, o que mudou e o que fazer, sem repetir o código nem o IP.
 *
 * Mesmo molde de `aviso-de-troca-de-email.ts`: a marca entra resolvida
 * (`marcaDaSaida`), estilo inline, zero asset externo, idioma de quem recebe.
 */
import { NEUTROS_DE_SAIDA, type MarcaDeSaida } from "@/lib/branding/saida";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

export interface AvisoDeRecuperacaoDeAcessoOpcoes {
  marca: MarcaDeSaida;
  /** A data e hora do uso, já formatadas. */
  data: string;
  idioma: Idioma;
}

export function buildAvisoDeRecuperacaoDeAcesso(opts: AvisoDeRecuperacaoDeAcessoOpcoes): {
  subject: string;
  html: string;
  text: string;
} {
  const t = (texto: string) => traduzir(texto, opts.idioma);
  const subject = t("Um código de recuperação foi usado na sua conta");
  const quando = t(
    "Em {data}, um código de recuperação desligou a verificação em duas etapas da sua conta e encerrou as sessões abertas.",
  ).replace("{data}", opts.data);
  const seFoiVoce = t("Se foi você, entre de novo e configure a verificação em duas etapas.");
  const seNaoFoiVoce = t(
    "Se não foi você, troque a sua senha agora pelo esqueci a senha e fale com o administrador da sua empresa.",
  );

  const logo = opts.marca.logoUrl
    ? `<p style="margin:0 0 24px"><img src="${escapeHtml(opts.marca.logoUrl)}" alt="${escapeHtml(opts.marca.nome)}" height="40" style="height:40px;width:auto;max-width:200px;border:0;display:block"></p>`
    : "";

  const html = `<!doctype html>
<html lang="${opts.idioma}">
<body style="margin:0;padding:0;background:${NEUTROS_DE_SAIDA.fundo};font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:${NEUTROS_DE_SAIDA.texto}">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    ${logo}
    <h1 style="font-size:20px;line-height:1.3;margin:0 0 16px;color:${NEUTROS_DE_SAIDA.texto}">
      ${escapeHtml(subject)}
    </h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(quando)}</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(seFoiVoce)}</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(seNaoFoiVoce)}</p>
  </div>
</body>
</html>`;

  const text = [quando, "", seFoiVoce, "", seNaoFoiVoce].join("\n");
  return { subject, html, text };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
