/**
 * A lista de canais de Conexões (base E, Etapa 3): o agrupamento por tipo, o
 * estado de cada linha e o endereço que guarda o que está aberto.
 *
 * O endereço é a parte que não pode mudar: `?aba=` e `?sub=` são os de antes da
 * moldura, e há links pelo sistema, redirecionamentos e specs que dependem deles.
 */
import { describe, expect, it } from "vitest";

import type { ChannelSession } from "@/hooks/channels/useChannelSessions";
import {
  CHANNEL_PROVIDER_EMAIL,
  CHANNEL_PROVIDER_INSTAGRAM,
  CHANNEL_PROVIDER_META,
  CHANNEL_PROVIDER_SITE,
  CHANNEL_PROVIDER_SOCIAL,
  DEFAULT_CHANNEL_PROVIDER,
  PROVIDERS_DE_MENSAGEM,
} from "@/lib/channels/capabilities";
import { fonteDeTemplates } from "@/lib/channels/templates-fonte";

import {
  canaisDeNumero,
  enderecoDeConexoes,
  estadoDoCanal,
  lerLugar,
  linhaAberta,
  montarGrupos,
  numeroEscolhido,
  tipoDoCanal,
} from "./canais-da-lista";

// O nome da sessão no transporte fica de fora de propósito: nada aqui o lê, e
// a coluna leva o nome de um provedor, que este lado da fronteira não escreve.
function canal(over: Partial<ChannelSession> = {}): ChannelSession {
  return {
    id: "qr-1",
    provider: DEFAULT_CHANNEL_PROVIDER,
    display_name: "Recepção",
    phone_number: "5511999999999",
    status: "WORKING",
    status_reason: null,
    last_health_check_at: null,
    last_status_change_at: null,
    daily_message_limit: 250,
    is_warmup_complete: null,
    created_at: "2026-08-01T00:00:00Z",
    ...over,
  } as ChannelSession;
}

const qr = canal();
const qrPausado = canal({ id: "qr-2", display_name: "Comercial", metadata: { disabled: true } });
const oficial = canal({ id: "of-1", provider: CHANNEL_PROVIDER_META, display_name: "Recepção oficial" });
// O canal intermediado sai da própria tabela de fontes: o teste não escreve o
// nome de quem intermedia, como a tela também não escreve.
const DO_PARCEIRO = PROVIDERS_DE_MENSAGEM.find((p) => fonteDeTemplates(p) === "parceiro");
const parceiro = canal({ id: "pa-1", provider: DO_PARCEIRO, display_name: "Parceiro" });
const social = canal({ id: "so-1", provider: CHANNEL_PROVIDER_SOCIAL, display_name: "instagram · loja" });
const instagram = canal({ id: "ig-1", provider: CHANNEL_PROVIDER_INSTAGRAM, display_name: "@loja" });
const email = canal({ id: "em-1", provider: CHANNEL_PROVIDER_EMAIL, display_name: "contato@loja" });
const site = canal({ id: "si-1", provider: CHANNEL_PROVIDER_SITE, display_name: "Chat" });

const params = (q: string) => new URLSearchParams(q);
const vazio = { sessoes: [], graphParceiro: null, loja: null, telefone: null, voz: null } as const;

describe("tipo e estado de um canal", () => {
  it("classifica pelo que o canal é, sem a tela nomear provedor", () => {
    expect(tipoDoCanal(qr)).toBe("qr");
    expect(tipoDoCanal(oficial)).toBe("oficial");
    expect(tipoDoCanal(parceiro)).toBe("parceiro");
    expect(tipoDoCanal(social)).toBe("social");
    expect(tipoDoCanal(instagram)).toBe("instagram");
    expect(tipoDoCanal(email)).toBe("email");
    expect(tipoDoCanal(site)).toBe("site");
  });

  it("os números são os de WhatsApp: rede social, e-mail, Instagram e chat do site ficam de fora", () => {
    const numeros = canaisDeNumero([qr, oficial, parceiro, social, instagram, email, site]);
    expect(numeros.map((c) => c.id)).toEqual(["qr-1", "of-1", "pa-1"]);
  });

  it("a pausa vence a saúde: pausado e no ar aparece como pausado", () => {
    expect(estadoDoCanal(qr)).toBe("conectado");
    expect(estadoDoCanal(qrPausado)).toBe("pausado");
    expect(estadoDoCanal(canal({ status: "SCAN_QR_CODE" }))).toBe("atencao");
    expect(estadoDoCanal(canal({ status: "FAILED" }))).toBe("caiu");
  });
});

describe("os grupos da coluna da esquerda", () => {
  it("sem canal nenhum, cada tipo continua na lista como porta para conectar", () => {
    const grupos = montarGrupos(vazio);
    expect(grupos.map((g) => g.titulo)).toEqual(["WhatsApp por QR", "WhatsApp oficial", "Redes sociais", "Outros canais"]);
    const linhas = grupos.flatMap((g) => g.linhas);
    expect(linhas.find((l) => l.chave === "numeros")).toMatchObject({ estado: "desligado", href: "/app/connections?aba=numeros" });
    expect(linhas.find((l) => l.chave === "oficial")).toMatchObject({ estado: "desligado", href: "/app/connections?aba=oficial" });
    expect(linhas.find((l) => l.chave === "parceiro")).toMatchObject({ rotulo: "Provedor parceiro" });
    // Telefone e voz sem leitura: a linha existe e não afirma estado.
    expect(linhas.find((l) => l.chave === "telefonia")).toMatchObject({ estado: null, href: "/app/connections?aba=telefonia" });
    expect(linhas.find((l) => l.chave === "voz")).toMatchObject({ estado: null, href: "/app/connections?aba=voz" });
  });

  it("cada canal entra no grupo do tipo dele, com o endereço que o abre", () => {
    const grupos = montarGrupos({ ...vazio, sessoes: [qr, qrPausado, oficial, parceiro, social, instagram, email, site] });
    const porId = Object.fromEntries(grupos.map((g) => [g.id, g.linhas]));
    expect(porId.qr?.map((l) => [l.chave, l.estado, l.href])).toEqual([
      ["numeros:qr-1", "conectado", "/app/connections?canal=qr-1"],
      ["numeros:qr-2", "pausado", "/app/connections?canal=qr-2"],
    ]);
    expect(porId.oficial?.map((l) => [l.chave, l.href])).toEqual([
      ["oficial:of-1", "/app/connections?aba=oficial&canal=of-1"],
      ["parceiro:pa-1", "/app/connections?aba=parceiro&canal=pa-1"],
    ]);
    // A conta de rede social abre a tela das redes; o Instagram direto, o
    // e-mail e o chat do site abrem a tela própria de cada um.
    expect(porId.sociais?.map((l) => l.href)).toEqual(["/app/connections?aba=sociais", "/app/settings/instagram"]);
    expect(porId.outros?.slice(0, 2).map((l) => l.href)).toEqual(["/app/settings/email", "/app/settings/chat-do-site"]);
  });

  it("o canal extra e a loja só aparecem na instalação que os liga", () => {
    const sem = montarGrupos(vazio);
    expect(sem.some((g) => g.id === "ecommerce")).toBe(false);
    expect(sem.flatMap((g) => g.linhas).some((l) => l.chave === "graph")).toBe(false);

    const com = montarGrupos({ ...vazio, graphParceiro: { label: "Parceiro X" }, loja: { estado: "conectado" } });
    expect(com.find((g) => g.id === "ecommerce")?.linhas).toEqual([
      expect.objectContaining({ chave: "loja", rotulo: "Nuvemshop", estado: "conectado", href: "/app/integrations/nuvemshop" }),
    ]);
    // O rótulo do canal extra vem pronto do servidor: não passa pelo dicionário.
    expect(com.flatMap((g) => g.linhas).find((l) => l.chave === "graph")).toMatchObject({ rotulo: "Parceiro X", traduzir: false });
  });
});

describe("o endereço guarda o que está aberto", () => {
  it("os parâmetros de antes da moldura continuam valendo", () => {
    expect(lerLugar(params(""), false)).toEqual({ aba: "numeros", sub: "conexao", canal: null, pedeDetalhe: false });
    expect(lerLugar(params("aba=oficial"), false)).toMatchObject({ aba: "oficial", sub: "conexao", pedeDetalhe: true });
    expect(lerLugar(params("aba=oficial&sub=templates"), false)).toMatchObject({ aba: "oficial", sub: "templates" });
    expect(lerLugar(params("aba=parceiro&sub=templates"), false)).toMatchObject({ aba: "parceiro", sub: "templates" });
    for (const aba of ["telefonia", "sociais", "voz"]) {
      expect(lerLugar(params(`aba=${aba}`), false).aba).toBe(aba);
    }
  });

  it("aba desconhecida cai nos números, e a do canal extra só abre onde ele está ligado", () => {
    expect(lerLugar(params("aba=nao-existe"), false)).toMatchObject({ aba: "numeros", pedeDetalhe: false });
    expect(lerLugar(params("aba=graph"), false).aba).toBe("numeros");
    expect(lerLugar(params("aba=graph"), true).aba).toBe("graph");
  });

  it("`?canal=` é o número escolhido, e pede o detalhe no celular", () => {
    expect(lerLugar(params("canal=qr-2"), false)).toEqual({ aba: "numeros", sub: "conexao", canal: "qr-2", pedeDetalhe: true });
  });

  it("monta o endereço sem o que é padrão", () => {
    expect(enderecoDeConexoes({ aba: "numeros" })).toBe("/app/connections");
    expect(enderecoDeConexoes({ aba: "numeros", detalhe: true })).toBe("/app/connections?aba=numeros");
    expect(enderecoDeConexoes({ aba: "numeros", canal: "qr-2", detalhe: true })).toBe("/app/connections?canal=qr-2");
    expect(enderecoDeConexoes({ aba: "oficial", sub: "conexao" })).toBe("/app/connections?aba=oficial");
    expect(enderecoDeConexoes({ aba: "oficial", sub: "templates", canal: "of-1" })).toBe(
      "/app/connections?aba=oficial&sub=templates&canal=of-1",
    );
  });
});

describe("o número que o detalhe mostra", () => {
  const sessoes = [qr, qrPausado, oficial];

  it("sem escolha, é o primeiro da aba", () => {
    expect(numeroEscolhido({ aba: "numeros", canal: null }, sessoes)?.id).toBe("qr-1");
    expect(numeroEscolhido({ aba: "oficial", canal: null }, sessoes)?.id).toBe("of-1");
    expect(linhaAberta({ aba: "numeros", canal: null }, sessoes)).toBe("numeros:qr-1");
  });

  it("com escolha, é o escolhido; escolha de outra aba ou que sumiu volta ao primeiro", () => {
    expect(numeroEscolhido({ aba: "numeros", canal: "qr-2" }, sessoes)?.id).toBe("qr-2");
    expect(numeroEscolhido({ aba: "numeros", canal: "of-1" }, sessoes)?.id).toBe("qr-1");
    expect(numeroEscolhido({ aba: "numeros", canal: "apagado" }, sessoes)?.id).toBe("qr-1");
  });

  it("aba sem número marca a linha do tipo; aba que não é de número marca a si mesma", () => {
    expect(numeroEscolhido({ aba: "parceiro", canal: null }, sessoes)).toBeNull();
    expect(linhaAberta({ aba: "parceiro", canal: null }, sessoes)).toBe("parceiro");
    expect(linhaAberta({ aba: "sociais", canal: null }, sessoes)).toBe("sociais");
    expect(numeroEscolhido({ aba: "telefonia", canal: "qr-1" }, sessoes)).toBeNull();
  });
});
