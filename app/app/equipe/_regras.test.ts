import { describe, expect, it } from "vitest";

import { resolverMencao } from "@/components/inbox/composer/MentionMenu";

import { contagemCurta, inserirArroba, presencaDe, quandoFoi, tamanhoLegivel } from "./_regras";

describe("chat da equipe: as contas da tela", () => {
  it("a pílula de não lidas para em 99+", () => {
    expect(contagemCurta(1)).toBe("1");
    expect(contagemCurta(99)).toBe("99");
    expect(contagemCurta(100)).toBe("99+");
  });

  it("mostra só a hora no mesmo dia, e dia com hora fora dele", () => {
    const agora = new Date(2026, 10, 16, 15, 0);
    const hoje = quandoFoi(new Date(2026, 10, 16, 9, 2).toISOString(), "pt-BR", agora);
    const ontem = quandoFoi(new Date(2026, 10, 15, 9, 2).toISOString(), "pt-BR", agora);
    expect(hoje).toBe("09:02");
    expect(ontem).toContain("15/11");
    expect(ontem).toContain("09:02");
  });

  it("o tamanho do anexo sai em B, KB e MB com vírgula", () => {
    expect(tamanhoLegivel(900)).toBe("900 B");
    expect(tamanhoLegivel(2048)).toBe("2 KB");
    expect(tamanhoLegivel(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });

  describe("presença", () => {
    const equipe = [
      { user_id: "aaa", present: true },
      { user_id: "BBB", present: false },
    ];

    it("online para quem tem sinal agora, fora para quem não tem", () => {
      expect(presencaDe("aaa", equipe)).toBe("online");
      expect(presencaDe("bbb", equipe)).toBe("fora");
    });

    it("sem a lista, ou sem a pessoa nela, não afirma nada", () => {
      expect(presencaDe("aaa", undefined)).toBeNull();
      expect(presencaDe("ccc", equipe)).toBeNull();
    });
  });

  describe("o botão do arroba", () => {
    it("no campo vazio digita só o arroba", () => {
      expect(inserirArroba("", 0)).toEqual({ texto: "@", cursor: 1 });
    });

    it("depois de um espaço não põe outro", () => {
      expect(inserirArroba("fala com ", 9)).toEqual({ texto: "fala com @", cursor: 10 });
    });

    it("colado numa palavra põe um espaço antes, e respeita o resto do texto", () => {
      expect(inserirArroba("oi tudo", 2)).toEqual({ texto: "oi @ tudo", cursor: 4 });
    });

    it("cursor fora do texto vai para o fim", () => {
      expect(inserirArroba("oi", 99)).toEqual({ texto: "oi @", cursor: 4 });
    });

    // A prova que importa: o que o botão escreve abre a MESMA lista de quem digita.
    it.each(["", "fala com ", "oi", "(ver"])("depois de %j o gatilho da menção abre", (antes) => {
      const depois = inserirArroba(antes, antes.length);
      expect(resolverMencao(depois.texto, depois.cursor)).toEqual({
        start: depois.cursor - 1,
        query: "",
      });
    });
  });
});
