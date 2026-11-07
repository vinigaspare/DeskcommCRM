/**
 * Quem só lê também pergunta se a empresa tem automático. Sem a resposta, a lista da
 * Fila pede só `aguardando`, a contagem do servidor soma `automatico`, e a aba diz 1
 * com a lista vazia. Achado na prova pela tela no crm-teste, em 07/11/2026.
 */
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({ auth: { signOut: vi.fn() } }),
  resetRealtimeAuthentication: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

import { AuthProvider, usePermission } from "@/hooks/auth/AuthProvider";
import type { ActiveOrg, AuthUser } from "@/lib/auth/types";

function pode(role: string) {
  const user = { id: "u1", email: "a@exemplo.test", is_platform_admin: false, organizations: [], idioma: "pt-BR" } as unknown as AuthUser;
  const activeOrg = { orgId: "o1", name: "Org", role } as unknown as ActiveOrg;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider user={user} activeOrg={activeOrg}>
      {children}
    </AuthProvider>
  );
  return renderHook(() => usePermission("ai.automatico.view"), { wrapper }).result.current;
}

describe("o fato do automático na Fila", () => {
  it.each(["viewer", "agent", "manager", "admin"])("%s pergunta", (role) => {
    expect(pode(role)).toBe(true);
  });
});
