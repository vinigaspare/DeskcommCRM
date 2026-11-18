import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { traduzir } from "@/lib/i18n/dicionario";
import { updateProfile } from "@/app/actions/settings/updateProfile";
import { ProfileForm } from "./_form";

/**
 * A tela de perfil em espanhol — o que ela MOSTRA e o que ela NÃO pode perder.
 *
 * 1. HIDRATAÇÃO: o form nascia em "pt-BR" sem receber o idioma salvo —
 *    salvar qualquer campo gravava pt-BR por cima. Sabotagem: remover
 *    `initialLocale` das props reprova o caso 1.
 * 2. VOZ: o espanhol é tuteio neutro ("Escribe", "Elige"). Reintroduzir
 *    voseo ("Escribí") reprova o caso 3.
 */

vi.mock("@/app/actions/settings/updateProfile", () => ({
  updateProfile: vi.fn(async () => ({ ok: true })),
}));

function renderForm(locale: "pt-BR" | "es", initialLocale: "pt-BR" | "es") {
  return render(
    <IdiomaProvider locale={locale}>
      <ProfileForm
        email="dona@empresa.com"
        initialFullName="Dona da Empresa"
        initialAvatarUrl={null}
        initialLocale={initialLocale}
        initialTimezone="America/Sao_Paulo"
      />
    </IdiomaProvider>,
  );
}

describe("ProfileForm em espanhol", () => {
  it("hidrata o idioma salvo — não nasce em pt-BR", () => {
    renderForm("es", "es");
    // O Radix Select também espelha as opções num <select> nativo oculto (por
    // acessibilidade), então "Español" aparece nele mesmo sem ser o valor
    // selecionado — asserção tem que mirar o valor VISÍVEL do combobox, não o
    // texto solto, senão a sabotagem (remover initialLocale) não reprova nada.
    expect(screen.getByRole("combobox", { name: "Idioma" })).toHaveTextContent("Español");
  });

  it("com locale es, os rótulos vêm do dicionário", () => {
    renderForm("es", "es");
    // Revisão visual de 18/11/2026: o rótulo é "Nome", como no desenho.
    expect(screen.getByText("Nombre")).toBeTruthy();
    expect(screen.getByText("Zona horaria")).toBeTruthy();
    expect(screen.queryByText("Nome")).toBeNull();
  });

  it("a voz do espanhol é tuteio neutro — voseo reprova", () => {
    expect(traduzir("Escreva uma mensagem…", "es")).toBe("Escribe un mensaje…");
    expect(traduzir("Escolha um modelo aprovado…", "es")).toBe("Elige una plantilla aprobada…");
  });
});

/**
 * Base E: o único salvar da tela mora no cabeçalho da casca, FORA do <form> na
 * árvore. Quem o liga ao formulário é o atributo `form`. Sabotagem: tirar o
 * `form={ID_DO_FORMULARIO}` do botão reprova o caso (o clique não envia nada).
 */
describe("ProfileForm: o salvar no cabeçalho da casca", () => {
  afterEach(() => document.querySelector("[data-cabecalho-direita]")?.remove());

  it("fora da casca não desenha o botão; na casca, ele envia o formulário", async () => {
    const { unmount } = renderForm("pt-BR", "pt-BR");
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    unmount();

    // O lugar que a casca oferece (`NoCabecalho` só desenha dentro dele).
    const lugar = document.createElement("div");
    lugar.setAttribute("data-cabecalho-direita", "");
    document.body.appendChild(lugar);
    renderForm("pt-BR", "pt-BR");

    const salvar = await screen.findByRole("button", { name: "Salvar" });
    expect(lugar.contains(salvar)).toBe(true);
    expect(salvar.closest("form")).toBeNull();
    expect((salvar as HTMLButtonElement).form?.id).toBe("form-do-perfil");

    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Nome de Teste" } });
    fireEvent.click(salvar);
    await waitFor(() =>
      expect(vi.mocked(updateProfile)).toHaveBeenCalledWith(
        expect.objectContaining({ full_name: "Nome de Teste", timezone: "America/Sao_Paulo" }),
      ),
    );
  });
});
