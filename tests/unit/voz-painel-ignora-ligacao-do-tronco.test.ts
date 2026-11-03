/**
 * NAUTILUS (6.6): o painel da chamada pelo WhatsApp não mostra ligação do tronco SIP.
 *
 * A prova pela tela achou: a ligação que a IA pôs na fila (status `starting`,
 * provider `sip`) chegava pelo Realtime de `voice_calls` e o painel abria
 * "Chamando…" com o nome do contato, horas antes de a ligação sair. Este painel
 * só sabe atender a chamada do WhatsApp (WaCalls); a do tronco não tem ponte de
 * áudio para o navegador.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const fonte = readFileSync(join(__dirname, "..", "..", "hooks/voice/useVoiceCallSession.ts"), "utf8");

describe("painel de chamada de voz", () => {
  it("descarta a linha do tronco SIP antes de decidir se ela é a chamada em andamento", () => {
    const inicio = fonte.indexOf("const onRealtimeChange = useCallback(");
    const corte = fonte.indexOf('provider === "sip") return;', inicio);
    const decisao = fonte.indexOf("setCall((atual)", inicio);
    expect(inicio).toBeGreaterThan(-1);
    expect(corte, "o corte do provider sip sumiu do tratamento do Realtime").toBeGreaterThan(inicio);
    expect(corte, "o corte tem de vir antes de o painel adotar a linha").toBeLessThan(decisao);
  });
});
