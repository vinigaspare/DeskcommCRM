/**
 * Lê o corpo de uma requisição como texto, parando no TETO de bytes.
 *
 * `req.text()` lê tudo o que chegar, de qualquer tamanho, para a memória do
 * processo, e só depois a rota decide o que fazer. Numa rota pública isso põe o
 * tamanho da requisição nas mãos de quem a manda. Aqui a leitura para assim que
 * passa do teto, e o restante do envio nem é lido.
 *
 * Duas portas, nesta ordem:
 *
 * 1. o `content-length` declarado (quando há) acima do teto recusa sem ler
 *    nada. Valor que não é número também recusa: um cabeçalho malformado não
 *    pode virar "sem limite";
 * 2. a leitura em fluxo conta os bytes de verdade, porque o cabeçalho pode
 *    faltar (envio em partes) ou mentir.
 *
 * Mesma régua de `lib/extensions/http.ts`, que já lia documento assim.
 *
 * Serve à requisição que chega (a rota de webhook de entrada) e à RESPOSTA que
 * o servidor recebe de um endereço que a empresa escolheu (o teste do provedor
 * personalizado): as duas têm cabeçalhos e um corpo em fluxo, e nas duas o
 * tamanho está nas mãos de quem está do outro lado.
 */
export type CorpoLido = { ok: true; texto: string } | { ok: false; motivo: "grande_demais" };

/** O que a leitura usa de `Request` ou de `Response`. */
export type ComCorpo = { headers: Headers; body: ReadableStream<Uint8Array> | null };

export async function lerCorpoComTeto(req: ComCorpo, tetoBytes: number): Promise<CorpoLido> {
  const declarado = req.headers.get("content-length");
  if (declarado !== null && (!/^\d+$/.test(declarado.trim()) || Number(declarado) > tetoBytes)) {
    await req.body?.cancel().catch(() => undefined);
    return { ok: false, motivo: "grande_demais" };
  }
  if (!req.body) return { ok: true, texto: "" };

  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > tetoBytes) {
        await leitor.cancel().catch(() => undefined);
        return { ok: false, motivo: "grande_demais" };
      }
      partes.push(value);
    }
  } finally {
    leitor.releaseLock();
  }

  const corpo = new Uint8Array(total);
  let posicao = 0;
  for (const parte of partes) {
    corpo.set(parte, posicao);
    posicao += parte.byteLength;
  }
  return { ok: true, texto: new TextDecoder().decode(corpo) };
}
