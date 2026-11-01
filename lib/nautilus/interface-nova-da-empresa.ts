/**
 * NAUTILUS: a chave `interface_nova` lida no servidor, para páginas que mudam
 * de forma com ela (hub de IA, índice de Configurações). Lê com a sessão de
 * quem abre; sem leitura, a interface de hoje.
 */
import { createClient } from "@/lib/supabase/server";

import { interfaceNovaLigada } from "./interface-nova";

export async function interfaceNovaDaEmpresa(orgId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  return interfaceNovaLigada(data?.settings);
}
