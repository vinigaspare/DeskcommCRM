/**
 * A PASSAGEM ESPERA O ENVIO QUE JÁ ESTÁ SAINDO.
 *
 * O modelo pode chamar `send_message` e `request_human_handoff` na MESMA rodada,
 * e o SDK executa as duas ao mesmo tempo. O envio paga a pausa humana antes de
 * sair; a passagem não paga nada e chega primeiro.
 *
 * Medido no crm-teste em 2026-11-04 (job 8b5ecb61): a passagem viu `seq === 0`,
 * concluiu que o modelo não tinha avisado ninguém e mandou o aviso padrão, com a
 * hora da jornada da equipe. Em seguida armou `force_human`, e a mensagem que o
 * modelo tinha escrito foi vetada no gate `stop`. O cliente leu o texto errado e
 * o certo morreu sem rastro na conversa.
 *
 * Por isso a passagem espera aqui antes de decidir se o piso é preciso. O envio
 * que falhar ou for vetado não avança `seq`, então o piso continua valendo para
 * o caso que ele existe para cobrir: o modelo que não falou nada.
 */

/** Teto da espera: o envio tem gates e pausa humana, mas a passagem não pode ficar presa a ele. */
const ESPERA_MAXIMA_DO_ENVIO_MS = 30_000;

export interface EnviosEmAndamento {
  acompanhar<T>(envio: PromiseLike<T> | T): PromiseLike<T> | T;
  esperar(limiteMs?: number): Promise<void>;
}

export function criarEnviosEmAndamento(): EnviosEmAndamento {
  const pendentes = new Set<Promise<unknown>>();

  return {
    acompanhar(envio) {
      if (envio === null || typeof envio !== "object" || !("then" in envio)) return envio;
      const acompanhado: Promise<unknown> = Promise.resolve(envio).then(
        () => undefined,
        () => undefined,
      );
      pendentes.add(acompanhado);
      void acompanhado.finally(() => pendentes.delete(acompanhado));
      return envio;
    },

    async esperar(limiteMs = ESPERA_MAXIMA_DO_ENVIO_MS) {
      // As ferramentas da mesma rodada começam na mesma volta do loop, em qualquer
      // ordem: cede uma volta para o envio chamado DEPOIS da passagem entrar na conta.
      await new Promise((resolver) => setImmediate(resolver));
      if (pendentes.size === 0) return;

      let relogio: ReturnType<typeof setTimeout> | undefined;
      const limite = new Promise<void>((resolver) => {
        relogio = setTimeout(resolver, limiteMs);
      });
      await Promise.race([Promise.all(pendentes).then(() => undefined), limite]);
      if (relogio !== undefined) clearTimeout(relogio);
    },
  };
}
