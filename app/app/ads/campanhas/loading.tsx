import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";

export default function Loading() {
  return <EsqueletoDeAjuste blocos={[{ tipo: "painel", altura: 40 }, { tipo: "lista", linhas: 8 }]} />;
}
