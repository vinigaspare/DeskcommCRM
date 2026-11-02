/**
 * A IMAGEM DO WORKER TEM FFMPEG (Bloco 6, passo 6.1 do pós-virada).
 *
 * O worker drena o `event_log` a cada 2 s e é quem quase sempre lê a mídia
 * (`media.derive_requested`). A leitura de vídeo chama `ffmpeg` por spawn; sem
 * o binário, todo vídeo virava texto vazio. O app já tinha; o worker não.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("imagens que leem mídia", () => {
  it.each(["Dockerfile", "Dockerfile.worker"])("%s instala o ffmpeg", (arquivo) => {
    expect(readFileSync(arquivo, "utf8")).toMatch(/^RUN apk add --no-cache ffmpeg$/m);
  });

  it("o worker registra a leitura de mídia no dreno do event_log", () => {
    const registro = readFileSync("lib/event-log/register-handlers.ts", "utf8");
    expect(registro).toContain("registerHandler(mediaDeriveHandler)");
    expect(readFileSync("workers/agent-worker/main.ts", "utf8")).toContain("runEventLogDrainLoop(");
  });
});
