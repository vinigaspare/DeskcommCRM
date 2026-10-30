"use client";
import { useState } from "react";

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
  if (estado === "feito") return <p className="text-sm font-medium">{textos.pronto}</p>;
  return (
    <div className="flex flex-col items-center gap-2">
      <Button
        type="button"
        disabled={estado === "enviando"}
        onClick={async () => {
          setEstado("enviando");
          const r = await fetch(`/api/v1/email/descadastro?t=${encodeURIComponent(token)}`, { method: "POST" });
          setEstado(r.ok ? "feito" : "erro");
        }}
      >
        {textos.confirmar}
      </Button>
      {estado === "erro" && <p className="text-sm text-destructive">{textos.erro}</p>}
    </div>
  );
}
