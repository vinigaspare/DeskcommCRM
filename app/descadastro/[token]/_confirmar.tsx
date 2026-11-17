"use client";
import { useState } from "react";

import { AVISO_DE_ERRO, AVISO_DE_SUCESSO } from "@/components/auth/MolduraDeAcesso";
import { Button } from "@/components/ui/button";

/** Os textos já vêm traduzidos da página (servidor), no idioma de quem abriu. */
export function ConfirmarDescadastro({
  token,
  textos,
}: {
  token: string;
  textos: { confirmar: string; pronto: string; erro: string };
}) {
  const [estado, setEstado] = useState<"pronto" | "enviando" | "feito" | "erro">("pronto");
  if (estado === "feito") {
    return (
      <p role="status" className={`${AVISO_DE_SUCESSO} text-center font-medium`}>
        {textos.pronto}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <Button
        type="button"
        className="w-full"
        carregando={estado === "enviando"}
        disabled={estado === "enviando"}
        onClick={async () => {
          setEstado("enviando");
          const r = await fetch(`/api/v1/email/descadastro?t=${encodeURIComponent(token)}`, { method: "POST" });
          setEstado(r.ok ? "feito" : "erro");
        }}
      >
        {textos.confirmar}
      </Button>
      {estado === "erro" && (
        <p role="alert" className={`${AVISO_DE_ERRO} text-center`}>
          {textos.erro}
        </p>
      )}
    </div>
  );
}
