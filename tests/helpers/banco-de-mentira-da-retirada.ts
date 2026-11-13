/**
 * Um banco em memória com o pedaço do cliente do Supabase que a retirada do
 * Google usa (`from`, `select`, `update`, filtros, `maybeSingle` e o `rpc` de
 * decifrar). Só para teste: o Google é um dublê e nada sai da máquina.
 */
type Linha = Record<string, unknown>;
type Filtro = (l: Linha) => boolean;

export interface BancoDeMentira {
  tabelas: Record<string, Linha[]>;
  /** Cada `update`, na ordem: tabela, campos gravados e ids alcançados. */
  escritas: Array<{ tabela: string; campos: Linha; ids: unknown[] }>;
  cliente: unknown;
}

export function bancoDeMentira(tabelas: Record<string, Linha[]>): BancoDeMentira {
  const escritas: BancoDeMentira["escritas"] = [];

  function consulta(tabela: string, modo: { update?: Linha }) {
    const filtros: Filtro[] = [];
    let limite: number | null = null;
    let ordem: string | null = null;
    const resolver = () => {
      const linhas = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
      if (modo.update) {
        for (const l of linhas) Object.assign(l, modo.update);
        escritas.push({ tabela, campos: modo.update, ids: linhas.map((l) => l.id) });
        return { data: linhas, error: null };
      }
      let saida = [...linhas];
      if (ordem) {
        const campo = ordem;
        saida.sort((a, b) => String(a[campo]).localeCompare(String(b[campo])));
      }
      if (limite !== null) saida = saida.slice(0, limite);
      return { data: saida.map((l) => ({ ...l })), error: null };
    };
    const cadeia = {
      select: () => cadeia,
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), cadeia),
      in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), cadeia),
      is: (c: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) === v), cadeia),
      lte: (c: string, v: string) => (filtros.push((l) => String(l[c]) <= v), cadeia),
      or: (expr: string) => {
        const campos = [...expr.matchAll(/([a-z_]+)\.not\.is\.null/g)].map((m) => m[1]!);
        filtros.push((l) => campos.some((c) => l[c] !== null && l[c] !== undefined));
        return cadeia;
      },
      order: (c: string) => ((ordem = c), cadeia),
      limit: (n: number) => ((limite = n), cadeia),
      maybeSingle: async () => {
        const { data } = resolver();
        return { data: data[0] ?? null, error: null };
      },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) =>
        Promise.resolve(resolver()).then(ok, erro),
    };
    return cadeia;
  }

  const cliente = {
    from: (tabela: string) => ({
      select: () => consulta(tabela, {}),
      update: (campos: Linha) => consulta(tabela, { update: campos }),
    }),
    // `decryptWebhookSecret` chama `fn_decrypt_oauth`; aqui o "cifrado" é o texto com `cifrado:`.
    rpc: async (nome: string, args: { ciphertext?: string }) => {
      if (nome !== "fn_decrypt_oauth")
        return { data: null, error: { message: `rpc ${nome} sem dublê` } };
      const bruto = (args.ciphertext ?? "").replace(/^\\x/, "");
      return bruto.startsWith("cifrado:")
        ? { data: bruto.slice(8), error: null }
        : { data: null, error: null };
    },
  };
  return { tabelas, escritas, cliente };
}
