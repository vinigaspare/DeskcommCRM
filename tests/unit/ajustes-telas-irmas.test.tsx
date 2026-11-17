/**
 * A fileira de telas irmãs dos Ajustes da empresa (base E, Etapa 9).
 *
 * Seis telas andam em pares. A fileira marca a tela aberta, leva à irmã por link
 * e some quando a pessoa não pode abrir a irmã: um controle de uma opção só não
 * troca nada, e um link que termina no 403 é pior que link nenhum.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TelasIrmas } from "@/app/app/settings/tenant/_irmas";

describe("fileira de telas irmãs dos Ajustes", () => {
  it.each([
    ["organizacao", "Organização", "Marca", "/app/settings/marca"],
    ["marca", "Marca", "Organização", "/app/settings/tenant"],
    ["financeiro", "Financeiro", "Plano e cobrança", "/app/settings/billing"],
    ["cobranca", "Plano e cobrança", "Financeiro", "/app/settings/tenant/financeiro"],
    ["metas", "Metas", "Recuperação", "/app/settings/recuperacao"],
    ["recuperacao", "Recuperação", "Metas", "/app/settings/metas"],
  ] as const)(
    "em %s marca a tela aberta e leva à irmã",
    (atual, nomeDaAtual, nomeDaIrma, hrefDaIrma) => {
      render(<TelasIrmas atual={atual} />);

      expect(screen.getAllByRole("link")).toHaveLength(2);
      expect(screen.getByRole("link", { name: nomeDaAtual })).toHaveAttribute(
        "aria-current",
        "page",
      );
      const irma = screen.getByRole("link", { name: nomeDaIrma });
      expect(irma).not.toHaveAttribute("aria-current");
      expect(irma).toHaveAttribute("href", hrefDaIrma);
    },
  );

  it("some quando a irmã não pode ser aberta por esta pessoa", () => {
    const { container } = render(<TelasIrmas atual="financeiro" esconder={["cobranca"]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("nunca esconde a tela aberta, mesmo que ela venha na lista", () => {
    render(<TelasIrmas atual="metas" esconder={["metas"]} />);

    expect(screen.getByRole("link", { name: "Metas" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Recuperação" })).toBeInTheDocument();
  });
});
