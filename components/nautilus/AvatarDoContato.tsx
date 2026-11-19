/**
 * NAUTILUS, base E: o avatar do contato com o selo do canal.
 *
 * Foto redonda quando o contato tem (servida por `/api/v1/contacts/[id]/avatar`,
 * que confere a sessão), senão as iniciais sobre o destaque suave. No canto, o
 * selo do canal por onde a conversa chegou: é ele que diz, na lista, se a pessoa
 * está no WhatsApp ou no Instagram.
 *
 * `<img>` e não `next/image`: a foto vem de rota autenticada do próprio app, e o
 * otimizador a buscaria sem o cookie de quem está vendo.
 */
import type { ComponentType } from "react";

import {
  ChatCircle,
  EnvelopeSimple,
  Globe,
  InstagramLogo,
  MessengerLogo,
  WhatsappLogo,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

type Icone = ComponentType<{ size?: number; weight?: "fill"; "aria-hidden"?: boolean }>;

const SELO_DO_CANAL: Record<string, { icone: Icone; fundo: string; nome: string }> = {
  whatsapp: { icone: WhatsappLogo, fundo: "bg-canal-whatsapp", nome: "WhatsApp" },
  instagram: { icone: InstagramLogo, fundo: "bg-canal-instagram", nome: "Instagram" },
  facebook: { icone: MessengerLogo, fundo: "bg-canal-messenger", nome: "Messenger" },
  site: { icone: Globe, fundo: "bg-neutral-600", nome: "Chat do site" },
  email: { icone: EnvelopeSimple, fundo: "bg-neutral-600", nome: "E-mail" },
};

export function iniciaisDoNome(nome: string): string {
  const partes = nome
    .replace(/[^\p{L}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (
    (
      (partes[0]?.[0] ?? "") + (partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? "") : "")
    ).toUpperCase() || "?"
  );
}

export function AvatarDoContato({
  nome,
  contatoId,
  temFoto = false,
  canal,
  className,
}: {
  /** O nome que a equipe vê: dá as iniciais. */
  nome: string;
  contatoId?: string | null;
  temFoto?: boolean;
  /** `conversations.channel`. Sem canal conhecido, o avatar fica sem selo. */
  canal?: string | null;
  className?: string;
}) {
  const selo = canal ? SELO_DO_CANAL[canal] : undefined;
  const Selo = selo?.icone ?? ChatCircle;
  return (
    <span className={cn("relative inline-flex size-10 shrink-0", className)}>
      {temFoto && contatoId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/v1/contacts/${contatoId}/avatar`}
          alt=""
          loading="lazy"
          className="size-full rounded-full object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="grid size-full place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent-700"
        >
          {iniciaisDoNome(nome)}
        </span>
      )}
      {selo ? (
        <span
          title={selo.nome}
          className={cn(
            "absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full text-white ring-2 ring-surface",
            selo.fundo,
          )}
        >
          <Selo size={10} weight="fill" aria-hidden />
          <span className="sr-only">{selo.nome}</span>
        </span>
      ) : null}
    </span>
  );
}
