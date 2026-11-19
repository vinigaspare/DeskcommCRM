"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Gauge,
  ChatsCircle,
  Buildings,
  ClipboardText,
  Scales,
  Warning,
  ChartBar,
  Users,
  ShieldCheck,
  CalendarBlank,
  Palette,
  Key,
  EnvelopeSimple,
  Gear,
  Plugs,
  WebhooksLogo,
  ArrowRight,
  Lock,
  PuzzlePiece,
  Stack,
  Receipt,
} from "@/lib/ui/icons";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SimboloDoProduto } from "@/components/branding/MarcaDoProduto";
import { marcaEhADoProduto } from "@/lib/branding";
import { useMarcaDaInstalacao } from "@/lib/branding/contexto";
import { useT } from "@/hooks/i18n/useT";
import type { ModuloOpcional } from "@/lib/instalacao/modulos";

interface NavItem {
  href: string;
  label: string;
  icon: PhosphorIcon;
  /** Só aparece com este módulo da instalação ligado (spec da cobrança §9). */
  modulo?: ModuloOpcional;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/admin/dashboard", label: "Painel", icon: Gauge },
  { href: "/admin/inbox", label: "Conversas", icon: ChatsCircle },
  { href: "/admin/tenants", label: "Empresas", icon: Buildings },
  { href: "/admin/audit", label: "Auditoria", icon: ClipboardText },
  { href: "/admin/lgpd", label: "LGPD", icon: Scales },
  { href: "/admin/incidents", label: "Incidentes", icon: Warning },
  { href: "/admin/usage", label: "Uso", icon: ChartBar },
  { href: "/admin/users", label: "Usuários", icon: Users },
  { href: "/admin/platform-admins", label: "Administradores", icon: ShieldCheck },
  // A porta da tela de marca. Ela NÃO entra em `lib/navigation/registry.ts`:
  // aquele registro descreve a navegação do tenant (`app/app/**`) e o teste de
  // completude que o vigia varre só aquela raiz. O admin de plataforma tem
  // navegação própria, e é esta lista.
  { href: "/admin/marca", label: "Marca", icon: Palette },
  // A porta da tela do app OAuth do Google — mesma razão da de cima: é
  // configuração da INSTALAÇÃO, e /admin tem navegação própria.
  { href: "/admin/google", label: "Google Agenda", icon: CalendarBlank },
  // A porta da tela do App da Meta (chave secreta e token de verificação do
  // webhook) — mesma razão da de cima: é da INSTALAÇÃO. O rótulo é o da aba de
  // Conexões, para quem vem de lá reconhecer o mesmo nome.
  { href: "/admin/meta", label: "API Oficial (Meta)", icon: WebhooksLogo },
  // A porta da tela que decide quem pode criar conta nesta instalação — mesma
  // razão das duas de cima: é configuração da INSTALAÇÃO, e /admin tem
  // navegação própria (o registro de `lib/navigation/` cobre só `app/app/**`).
  { href: "/admin/cadastro", label: "Cadastro", icon: Key },
  // A porta da tela do servidor de e-mail (SMTP) — mesma razão das de cima: um
  // servidor de e-mail manda o e-mail de todas as empresas desta VPS, então é
  // configuração da INSTALAÇÃO, e /admin tem navegação própria (o registro de
  // `lib/navigation/` cobre só `app/app/**`). O rótulo é "E-mail" e não "SMTP"
  // porque quem instala não precisa conhecer a sigla para achar a tela.
  { href: "/admin/email", label: "E-mail", icon: EnvelopeSimple },
  // A porta da tela do COMPORTAMENTO da instalação (issue #1034) — mesma razão
  // das três de cima: são chaves da INSTALAÇÃO, e /admin tem navegação própria.
  //
  // Rótulo "Recursos opcionais", e não mais "Comportamento" (doc 80): era aqui
  // que se ligavam os módulos, e o mantenedor procurou onde ligar recursos sem
  // achar — "Comportamento" não sugere "ligar recursos". A tela agora junta os
  // módulos, as chaves de comportamento e o que depende do servidor.
  { href: "/admin/sistema", label: "Recursos opcionais", icon: Gear },
  // A porta da tela que libera endereços da rede interna (decisão 22-d, #1004).
  // Mesma razão das de cima: o objeto é a MÁQUINA, não uma empresa — e a
  // decisão pede explicitamente que o lugar onde o dono controla seja visível.
  // Sem esta linha a tela existiria e só se chegaria nela digitando a URL.
  { href: "/admin/destinos-internos", label: "Destinos internos", icon: Plugs },
  // A porta das CREDENCIAIS da instalação (migration 0341): a chave do serviço
  // de e-mail, o remetente, os contatos — o que antes só se trocava por SSH.
  //
  // ⚠️ RÓTULO E ÍCONE ESCOLHIDOS CONTRA A VIZINHA DE CIMA. A tela
  // "Comportamento" (/admin/sistema, issue #1034) nasceu em paralelo e usa
  // `Gear`. Uma segunda engrenagem chamada "Configuração" ao lado dela deixaria
  // o operador sem saber qual abrir — "comportamento" e "configuração" são quase
  // sinônimos para quem não programa. "Credenciais" diz o que tem lá dentro, e
  // o cadeado diz que é algo guardado.
  { href: "/admin/configuracao", label: "Credenciais", icon: Lock },
  // A PORTA QUE FALTAVA. O catálogo de extensões é da INSTALAÇÃO
  // (`extension_catalogs` não tem `organization_id`), mas a única tela que o
  // mostrava vivia no menu da EMPRESA — o dono do servidor precisava entrar
  // numa organização qualquer para ver de onde vêm as extensões do servidor
  // dele. Mesma divisão errada que o DEC-009 achou no e-mail.
  //
  // `PuzzlePiece` é o mesmo ícone da entrada de Extensões no menu da empresa
  // (`lib/navigation/catalogo.ts`), de propósito: são duas vistas do mesmo
  // assunto, e ícones diferentes fariam parecer dois assuntos.
  { href: "/admin/extensoes", label: "Extensões", icon: PuzzlePiece },
  // A PORTA QUE FALTAVA (achado da revisão do PR #1578): a tela existia e as
  // rotas de honorários já apontavam o operador para cá na mensagem de erro
  // ("instale em Configurações da instalação › Módulos"), mas só se chegava
  // digitando a URL — a mesma classe de defeito que a entrada de cima corrigiu
  // para Extensões, só que `tests/unit/navegacao-completude.test.ts` não cobre
  // `/admin/**`, então nada acusava.
  { href: "/admin/modulos", label: "Módulos", icon: Stack },
  // A porta da cobrança do revendedor (spec §9, §13): a tela só existe com a
  // chave `cobranca` ligada — desligada, `/admin/cobranca` responde 404 e o
  // menu do dono segue igual.
  { href: "/admin/cobranca", label: "Cobrança", icon: Receipt, modulo: "cobranca" },
];

/**
 * Nautilus (Etapa 13): o menu do admin em três seções, na ordem de NAV_ITEMS.
 * Item sem seção cai em "Instalação", para não sumir.
 */
const SECOES_DO_ADMIN = ["Operação", "Pessoas e acesso", "Instalação"] as const;
const SECAO_DO_ITEM: Record<string, (typeof SECOES_DO_ADMIN)[number]> = {
  "/admin/dashboard": "Operação",
  "/admin/inbox": "Operação",
  "/admin/tenants": "Operação",
  "/admin/usage": "Operação",
  "/admin/incidents": "Operação",
  "/admin/users": "Pessoas e acesso",
  "/admin/platform-admins": "Pessoas e acesso",
  "/admin/cadastro": "Pessoas e acesso",
  "/admin/audit": "Pessoas e acesso",
  "/admin/lgpd": "Pessoas e acesso",
};
export function secaoDoItemDoAdmin(href: string): (typeof SECOES_DO_ADMIN)[number] {
  return SECAO_DO_ITEM[href] ?? "Instalação";
}

interface AdminSidebarProps {
  userEmail: string;
  /** Módulos ligados na instalação: decidem as entradas com `modulo`. Padrão: nenhum. */
  modulosLigados?: readonly ModuloOpcional[];
  /** "mobile" = conteúdo desta MESMA navegação dentro do drawer que `AdminShell`
   * abre abaixo de `lg` — mesmo padrão de `components/shell/Sidebar.tsx`. */
  variant?: "desktop" | "mobile";
}

export function AdminSidebar({
  userEmail,
  variant = "desktop",
  modulosLigados = [],
}: AdminSidebarProps) {
  const t = useT();
  const isMobile = variant === "mobile";
  const pathname = usePathname();
  // Por PROP do servidor, e nunca `branding()`: aquela função lê fontes
  // diferentes nos dois lados da fronteira (`window.__PUBLIC_ENV__` no
  // navegador, `process.env` no servidor), e desde que o layout raiz passou a
  // injetar a marca do BANCO as duas divergem — o nome renderizado no SSR não
  // batia com o hidratado, que é hydration mismatch. Ver `lib/branding/contexto.tsx`.
  const marca = useMarcaDaInstalacao();

  // Base E: o menu do painel no jeito do menu do CRM (`MenuNovo`). No desktop é
  // um painel de vidro com cantos arredondados, preso logo abaixo das faixas
  // do topo (`--faixas-do-admin`, que a casca declara: 40px da tarja do modo
  // plataforma, mais o aviso de SMTP quando ele existe); no celular é o conteúdo da folha que a casca abre,
  // sem moldura própria. Item ativo em pílula azul com texto branco.
  const conteudo = (
    <>
      <div className="flex min-h-12 items-center gap-3 px-1.5 pt-1 pb-2">
        {/* O nome já está escrito ao lado — o símbolo é reforço, não legenda. */}
        {marcaEhADoProduto(marca) && (
          <SimboloDoProduto nome={marca.name} decorativo className="h-9 w-9 shrink-0" />
        )}
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[13px] leading-snug text-muted-foreground">
            {marca.name}
          </span>
          <span className="truncate text-[15px] leading-snug font-semibold tracking-tight text-foreground lg:text-sm">
            {t("Admin Plataforma")}
          </span>
        </div>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto" aria-label={t("Navegação plataforma")}>
        {SECOES_DO_ADMIN.map((secao) => {
          const itens = NAV_ITEMS.filter(
            (item) =>
              (!item.modulo || modulosLigados.includes(item.modulo)) &&
              secaoDoItemDoAdmin(item.href) === secao,
          );
          if (itens.length === 0) return null;
          return (
            <div key={secao} className="space-y-0.5 pb-2" data-secao-do-admin={secao}>
              <p className="px-3.5 pt-3 pb-1 text-[13px] leading-snug font-medium text-muted-foreground">
                {secao === "Operação"
                  ? t("Operação")
                  : secao === "Pessoas e acesso"
                    ? t("Pessoas e acesso")
                    : t("Instalação")}
              </p>
              {itens.map((item) => {
                const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-full px-3.5 text-[15px] leading-tight lg:h-10 lg:text-sm",
                      "transition-[color,background-color,scale] duration-fast ease-out active:scale-[0.98]",
                      "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                      isActive
                        ? "bg-accent font-semibold text-accent-foreground shadow-xs"
                        : "text-foreground hover:bg-surface-elevated",
                    )}
                  >
                    <Icon
                      size={20}
                      weight={isActive ? "fill" : "regular"}
                      aria-hidden
                      className="shrink-0"
                    />
                    <span className="truncate">{t(item.label)}</span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="space-y-1 border-t border-border pt-2">
        <Link
          href="/app"
          className="flex h-11 items-center gap-2 rounded-full px-3.5 text-[13px] text-muted-foreground transition-colors duration-fast hover:bg-surface-elevated hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:h-9"
        >
          <ArrowRight size={16} aria-hidden />
          <span>{t("Voltar pra app")}</span>
        </Link>
        <p className="truncate px-3.5 pb-1 text-[13px] text-muted-foreground" title={userEmail}>
          {userEmail}
        </p>
      </div>
    </>
  );

  if (isMobile) {
    return <aside className="flex h-full w-full flex-col gap-1 bg-surface p-3">{conteudo}</aside>;
  }

  return (
    <aside className="sticky top-[var(--faixas-do-admin,2.5rem)] hidden h-[calc(100dvh-var(--faixas-do-admin,2.5rem))] w-[17rem] shrink-0 flex-col self-start py-3 pl-3 lg:flex">
      <div className="ds-vidro flex min-h-0 flex-1 flex-col gap-1 rounded-2xl p-3">{conteudo}</div>
    </aside>
  );
}
