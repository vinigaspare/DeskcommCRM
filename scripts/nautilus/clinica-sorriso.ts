/**
 * Clínica Sorriso: a empresa de demonstração da base E.
 *
 * Cria, no banco para onde as credenciais apontam, uma empresa só com dado
 * fictício, sem número de WhatsApp, para os prints de conferência das telas
 * (plano de aplicação da base E, decisão 12 de 16/11/2026). Os nomes e os
 * números saem dos desenhos aprovados em custos-nautilus-crm.vercel.app/telas.
 *
 * TRÊS MODOS
 *
 *   npx tsx scripts/nautilus/clinica-sorriso.ts              simula (padrão)
 *   npx tsx scripts/nautilus/clinica-sorriso.ts --aplicar    grava
 *   npx tsx scripts/nautilus/clinica-sorriso.ts --remover    apaga o que gravou
 *
 * A simulação não lê credencial nem abre conexão: só lista o que criaria.
 * `--json` troca a lista pelo plano inteiro em JSON.
 *
 * `--aplicar --ligar-modulos` liga também CRM B2B, Propostas e Fluxos de
 * atendimento em `platform_config`. Essas chaves são DA INSTALAÇÃO: valem para
 * todas as empresas do banco, e por isso ficam atrás de uma flag própria.
 * `--remover --desligar-modulos` desliga só as que este script ligou.
 *
 * IDEMPOTENTE
 *
 * Todo id é derivado (UUID v5) de um nome fixo. Rodar duas vezes não duplica
 * nada: a segunda rodada encontra as mesmas chaves e não regrava (INSERT ...
 * ON CONFLICT DO NOTHING). Não há UPDATE em linha existente, de propósito:
 * UPDATE de negócio emite evento (`lead.won`, `lead.assigned`) e lançamento
 * pago é imutável.
 *
 * REMOÇÃO POR ID
 *
 * `--remover` recalcula os mesmos ids e apaga por eles, sempre com
 * `organization_id` da própria empresa no filtro. O que os gatilhos do banco
 * criaram junto com a empresa (funil, tipos de horário) sai na cascata da
 * exclusão dela. Nenhuma outra empresa é lida nem tocada.
 *
 * NADA SAI PARA FORA
 *
 *   - sem canal de envio: a única sessão é do provedor `site`, parada e
 *     arquivada, só para as conversas terem onde morar;
 *   - telefones com DDD 10, que não existe no Brasil;
 *   - mensagens marcadas `historico_importado`, que os gatilhos de evento pulam;
 *   - conversas já com dona, para não pedir distribuição;
 *   - agentes em rascunho e pausados, campanhas pausadas ou concluídas com
 *     destinatário em estado final, fluxos em rascunho;
 *   - tipos de horário sem lembrete.
 *
 * SENHA
 *
 * As quatro pessoas nascem sem senha. Para entrar com elas, defina
 * `CLINICA_SORRISO_SENHA` no ambiente e rode `--aplicar` de novo: o script
 * grava a senha e nunca a imprime.
 *
 * O QUE JÁ FOI ENSAIADO, E O QUE NÃO
 *
 * Em 16/11/2026 o plano inteiro foi gravado, regravado e removido num Postgres
 * descartável com o `supabase/baseline.sql`, no papel `service_role`: as 22
 * tabelas aceitaram as linhas, a segunda rodada não criou nada, nenhuma linha
 * entrou em `event_log` nem em `job_queue`, e a remoção não deixou sobra. O
 * ensaio pegou duas travas que a leitura não tinha pego (a carteira do contato
 * e a sessão da campanha). Ele não passa pela API: criar login com id fixo e o
 * `upsert` pela REST só rodam de verdade no primeiro `--aplicar`.
 *
 * `scripts/**` fica fora do `tsconfig.json`. Para conferir os tipos deste
 * arquivo contra `lib/database.types.ts`:
 *   npx tsc --noEmit -p scripts/nautilus/tsconfig.clinica-sorriso.json
 */
import { createHash } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../../lib/database.types";
import { anunciarDestino, credenciaisSupabaseDeTeste } from "../lib/env-de-teste";

// ── Identidade ───────────────────────────────────────────────────────────────

const SCRIPT = "scripts/nautilus/clinica-sorriso.ts";
const SEMENTE = "nautilus:clinica-sorriso:v1";
const SLUG = "clinica-sorriso";
const NOME = "Clínica Sorriso";
const RAZAO_SOCIAL = "Clínica Sorriso Odontologia (demonstração)";
const FUSO = "America/Sao_Paulo";
/** São Paulo não tem horário de verão desde 2019: UTC-3 o ano inteiro. */
const HORAS_DE_SP_ATE_UTC = 3;
/** DDD 10 não existe no Brasil: o número não chega a ninguém. */
const DDD_QUE_NAO_EXISTE = "10";

type Tabelas = Database["public"]["Tables"];
type NomeDaTabela = keyof Tabelas;
type Linha<N extends NomeDaTabela> = Tabelas[N]["Insert"];
type Banco = SupabaseClient<Database>;

/** UUID v5 (SHA-1) de um nome dentro do espaço deste script. */
function id(chave: string): string {
  const h = createHash("sha1").update(`${SEMENTE}:${chave}`).digest();
  h[6] = ((h[6] ?? 0) & 0x0f) | 0x50;
  h[8] = ((h[8] ?? 0) & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const ORG = id("organizacao");

// ── Equipe ───────────────────────────────────────────────────────────────────

type Papel = "admin" | "agent";
type ChaveDePessoa = "marina" | "ana" | "lucas" | "bia";

const EQUIPE: ReadonlyArray<{ chave: ChaveDePessoa; nome: string; papel: Papel; email: string }> = [
  { chave: "marina", nome: "Marina", papel: "admin", email: "marina.sorriso@exemplo.test" },
  { chave: "ana", nome: "Ana", papel: "agent", email: "ana.sorriso@exemplo.test" },
  { chave: "lucas", nome: "Lucas", papel: "agent", email: "lucas.sorriso@exemplo.test" },
  { chave: "bia", nome: "Bia", papel: "agent", email: "bia.sorriso@exemplo.test" },
];

const pessoa = (chave: ChaveDePessoa): string => id(`pessoa:${chave}`);

// ── Módulos da instalação (opcionais, flag própria) ─────────────────────────

const MODULOS_DA_INSTALACAO = [
  { chave: "MODULO_CRM_B2B", nome: "CRM B2B" },
  { chave: "MODULO_PROPOSTAS", nome: "Propostas" },
  { chave: "MODULO_FLUXOS_DE_ATENDIMENTO", nome: "Fluxos de atendimento" },
] as const;

// ── Funil ────────────────────────────────────────────────────────────────────

const ETAPAS = [
  { slug: "novo_contato", nome: "Novo contato", quantos: 64, totalEmReais: 38_400, ganho: false },
  { slug: "qualificado", nome: "Qualificado", quantos: 31, totalEmReais: 27_900, ganho: false },
  { slug: "orcamento", nome: "Orçamento", quantos: 17, totalEmReais: 42_100, ganho: false },
  { slug: "agendado", nome: "Agendado", quantos: 12, totalEmReais: 18_600, ganho: false },
  { slug: "fechado", nome: "Fechado", quantos: 9, totalEmReais: 21_300, ganho: true },
] as const;

type SlugDaEtapa = (typeof ETAPAS)[number]["slug"];

/** O que só existe depois que a empresa nasce. Na simulação são rótulos. */
type Referencias = {
  funil: string;
  etapa: Record<SlugDaEtapa, string>;
  modelo: string;
};

const REFERENCIAS_DA_SIMULACAO: Referencias = {
  funil: "(funil padrão da empresa, convertido em Pacientes)",
  etapa: {
    novo_contato: "(etapa Novo contato)",
    qualificado: "(etapa Qualificado)",
    orcamento: "(etapa Orçamento)",
    agendado: "(etapa Agendado)",
    fechado: "(etapa Fechado)",
  },
  modelo: "(modelo padrão da empresa)",
};

// ── Catálogo ─────────────────────────────────────────────────────────────────

const PRODUTOS = [
  { codigo: "AVA-01", nome: "Avaliação", categoria: "Consulta", reais: 350, ativo: true },
  { codigo: "LIM-01", nome: "Limpeza", categoria: "Prevenção", reais: 280, ativo: true },
  { codigo: "CLA-01", nome: "Clareamento", categoria: "Estética", reais: 890, ativo: true },
  { codigo: "RES-01", nome: "Restauração", categoria: "Tratamento", reais: 320, ativo: true },
  {
    codigo: "CAN-01",
    nome: "Tratamento de canal",
    categoria: "Tratamento",
    reais: 1_100,
    ativo: true,
  },
  { codigo: "IMP-01", nome: "Implante unitário", categoria: "Implante", reais: 4_800, ativo: true },
  {
    codigo: "ORT-01",
    nome: "Aparelho ortodôntico",
    categoria: "Ortodontia",
    reais: 6_400,
    ativo: false,
  },
] as const;

const produto = (codigo: (typeof PRODUTOS)[number]["codigo"]): string => id(`produto:${codigo}`);

// ── Pacientes com nome nos desenhos ──────────────────────────────────────────

type Origem = "instagram" | "google" | "indicacao" | "whatsapp";
type Canal = "whatsapp" | "instagram";

type Nomeado = {
  chave: string;
  nome: string;
  /** Os oito dígitos finais vêm do desenho; o DDD é trocado pelo que não existe. */
  finalDoTelefone: string;
  etiquetas: string[];
  origem: Origem;
  canal: Canal;
  dona: ChaveDePessoa;
  etapa: SlugDaEtapa;
  negocio: string;
  reais: number;
  ultimaMensagem: string;
  minutosAtras: number;
  diasParado?: number;
};

const NOMEADOS: readonly Nomeado[] = [
  {
    chave: "juliana-prado",
    nome: "Juliana Prado",
    finalDoTelefone: "987654321",
    etiquetas: ["Limpeza", "Novo paciente"],
    origem: "instagram",
    canal: "whatsapp",
    dona: "ana",
    etapa: "novo_contato",
    negocio: "Limpeza + clareamento",
    reais: 1_250,
    ultimaMensagem: "Quero agendar limpeza para sábado",
    minutosAtras: 2,
  },
  {
    chave: "rafael-costa",
    nome: "Rafael Costa",
    finalDoTelefone: "954321098",
    etiquetas: ["Clareamento"],
    origem: "instagram",
    canal: "instagram",
    dona: "lucas",
    etapa: "novo_contato",
    negocio: "Clareamento",
    reais: 890,
    ultimaMensagem: "Quanto custa o clareamento?",
    minutosAtras: 8,
  },
  {
    chave: "patricia-lima",
    nome: "Patrícia Lima",
    finalDoTelefone: "943210987",
    etiquetas: ["Limpeza"],
    origem: "indicacao",
    canal: "whatsapp",
    dona: "bia",
    etapa: "qualificado",
    negocio: "Limpeza",
    reais: 280,
    ultimaMensagem: "Qual horário está disponível?",
    minutosAtras: 15,
  },
  {
    chave: "bruno-almeida",
    nome: "Bruno Almeida",
    finalDoTelefone: "976543210",
    etiquetas: ["Ortodontia", "Convênio"],
    origem: "google",
    canal: "whatsapp",
    dona: "ana",
    etapa: "qualificado",
    negocio: "Avaliação ortodôntica",
    reais: 3_200,
    ultimaMensagem: "Vocês aceitam convênio?",
    minutosAtras: 32,
  },
  {
    chave: "carla-mendes",
    nome: "Carla Mendes",
    finalDoTelefone: "965432109",
    etiquetas: ["Implante", "Alto valor"],
    origem: "google",
    canal: "whatsapp",
    dona: "ana",
    etapa: "orcamento",
    negocio: "Implante",
    reais: 4_800,
    ultimaMensagem: "Vou ver com meu marido e te aviso",
    minutosAtras: 9 * 24 * 60,
    diasParado: 9,
  },
  {
    chave: "gustavo-reis",
    nome: "Gustavo Reis",
    finalDoTelefone: "932109876",
    etiquetas: ["Ortodontia"],
    origem: "instagram",
    canal: "instagram",
    dona: "lucas",
    etapa: "orcamento",
    negocio: "Ortodontia",
    reais: 6_400,
    ultimaMensagem: "Consigo parcelar o aparelho?",
    minutosAtras: 95,
  },
  {
    chave: "marcos-vieira",
    nome: "Marcos Vieira",
    finalDoTelefone: "921098765",
    etiquetas: ["Avaliação"],
    origem: "whatsapp",
    canal: "whatsapp",
    dona: "bia",
    etapa: "agendado",
    negocio: "Avaliação",
    reais: 350,
    ultimaMensagem: "Combinado, até segunda",
    minutosAtras: 20 * 60,
  },
  {
    chave: "fernanda-dias",
    nome: "Fernanda Dias",
    finalDoTelefone: "910987654",
    etiquetas: ["Clareamento"],
    origem: "instagram",
    canal: "whatsapp",
    dona: "ana",
    etapa: "fechado",
    negocio: "Clareamento",
    reais: 890,
    ultimaMensagem: "Amei o resultado, obrigada!",
    minutosAtras: 45,
  },
];

// ── Pacientes gerados ────────────────────────────────────────────────────────

const PRIMEIROS = [
  "Aline",
  "André",
  "Beatriz",
  "Caio",
  "Camila",
  "Daniel",
  "Débora",
  "Eduardo",
  "Elaine",
  "Felipe",
  "Gabriela",
  "Henrique",
  "Isabela",
  "João",
  "Larissa",
  "Leonardo",
  "Letícia",
  "Mateus",
  "Natália",
  "Otávio",
  "Paula",
  "Pedro",
  "Renata",
  "Ricardo",
  "Sabrina",
  "Thiago",
  "Vanessa",
  "Wagner",
  "Yasmin",
  "Tatiane",
] as const;
const SOBRENOMES = [
  "Albuquerque",
  "Barros",
  "Cardoso",
  "Duarte",
  "Esteves",
  "Ferraz",
  "Guimarães",
  "Lacerda",
  "Macedo",
  "Nogueira",
  "Pacheco",
  "Queiroz",
  "Rezende",
  "Siqueira",
  "Teixeira",
  "Valadares",
  "Xavier",
  "Zanetti",
  "Moraes",
  "Antunes",
] as const;
const ORIGENS: readonly Origem[] = ["instagram", "google", "indicacao", "whatsapp"];
const DONAS: readonly ChaveDePessoa[] = ["ana", "lucas", "bia"];
const SERVICOS = [
  "Avaliação",
  "Limpeza",
  "Clareamento",
  "Restauração",
  "Tratamento de canal",
  "Implante",
  "Ortodontia",
] as const;

/** Total de contatos: os 8 nomeados, os que têm negócio e os antigos da campanha. */
const TOTAL_DE_CONTATOS = 300;
const TOTAL_DE_NEGOCIOS = ETAPAS.reduce((soma, e) => soma + e.quantos, 0);

const de = <T>(lista: readonly T[], i: number): T => lista[i % lista.length] as T;

type Paciente = {
  chave: string;
  nome: string;
  telefone: string;
  etiquetas: string[];
  origem: Origem;
  dona: ChaveDePessoa;
};

function pacientes(): Paciente[] {
  const nomeados: Paciente[] = NOMEADOS.map((n) => ({
    chave: n.chave,
    nome: n.nome,
    telefone: `+55${DDD_QUE_NAO_EXISTE}${n.finalDoTelefone}`,
    etiquetas: n.etiquetas,
    origem: n.origem,
    dona: n.dona,
  }));
  const gerados: Paciente[] = [];
  for (let i = 0; i < TOTAL_DE_CONTATOS - nomeados.length; i += 1) {
    const sobrenome = de(SOBRENOMES, i * 7 + Math.floor(i / PRIMEIROS.length));
    gerados.push({
      chave: `gerado-${String(i + 1).padStart(3, "0")}`,
      nome: `${de(PRIMEIROS, i)} ${sobrenome}`,
      telefone: `+55${DDD_QUE_NAO_EXISTE}9${String(40_000_000 + i * 7_919)}`,
      etiquetas: [de(SERVICOS, i * 3)],
      origem: de(ORIGENS, i),
      dona: de(DONAS, i),
    });
  }
  return [...nomeados, ...gerados];
}

const contato = (chave: string): string => id(`contato:${chave}`);

// ── Tempo ────────────────────────────────────────────────────────────────────

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const iso = (d: Date): string => d.toISOString();
const antes = (agora: Date, minutos: number): Date => new Date(agora.getTime() - minutos * MIN);

/** Meia-noite de hoje em São Paulo, como instante UTC. */
function inicioDoDia(agora: Date): Date {
  const emSP = new Date(agora.getTime() - HORAS_DE_SP_ATE_UTC * 60 * MIN);
  return new Date(
    Date.UTC(emSP.getUTCFullYear(), emSP.getUTCMonth(), emSP.getUTCDate(), HORAS_DE_SP_ATE_UTC),
  );
}

/** Segunda-feira desta semana em São Paulo, à meia-noite. */
function inicioDaSemana(agora: Date): Date {
  const hoje = inicioDoDia(agora);
  const diaDaSemana = new Date(hoje.getTime() - HORAS_DE_SP_ATE_UTC * 60 * MIN).getUTCDay();
  return new Date(hoje.getTime() - ((diaDaSemana + 6) % 7) * DIA);
}

const naHora = (dia: Date, hora: number, minuto = 0): Date =>
  new Date(dia.getTime() + (hora * 60 + minuto) * MIN);

/** `AAAA-MM-DD` no calendário de São Paulo. */
function dataDeSP(d: Date): string {
  return new Date(d.getTime() - HORAS_DE_SP_ATE_UTC * 60 * MIN).toISOString().slice(0, 10);
}

// ── O plano ──────────────────────────────────────────────────────────────────

type Passo = {
  [N in NomeDaTabela]: { tabela: N; oQue: string; linhas: Array<Linha<N>> };
}[NomeDaTabela];

function passo<N extends NomeDaTabela>(tabela: N, oQue: string, linhas: Array<Linha<N>>): Passo {
  return { tabela, oQue, linhas } as unknown as Passo;
}

const centavos = (reais: number): number => Math.round(reais * 100);

function montarPlano(agora: Date, ref: Referencias): Passo[] {
  const gente = pacientes();
  const hoje = inicioDoDia(agora);
  const segunda = inicioDaSemana(agora);
  const sessao = id("sessao:demonstracao");
  const agenteRecepcao = id("agente:recepcao");

  // 1. Catálogo
  const produtos = passo(
    "catalog_products",
    "serviços de clínica odontológica, com código e preço",
    PRODUTOS.map((p) => ({
      id: produto(p.codigo),
      organization_id: ORG,
      codigo: p.codigo,
      nome: p.nome,
      categoria: p.categoria,
      preco_cents: centavos(p.reais),
      moeda: "BRL",
      ativo: p.ativo,
    })),
  );

  // 2. Contatos
  const contatos = passo(
    "contacts",
    `pacientes fictícios, telefone com DDD ${DDD_QUE_NAO_EXISTE} (que não existe)`,
    gente.map((g) => ({
      id: contato(g.chave),
      organization_id: ORG,
      name: g.nome,
      phone_number: g.telefone,
      tags: g.etiquetas,
      source: g.origem,
      // Dona gravada exige origem e data (trava `contacts_carteira_trio_coerente`).
      carteira_user_id: pessoa(g.dona),
      carteira_origem: "manual",
      carteira_definida_em: iso(agora),
    })),
  );

  // 3. A sessão que guarda as conversas: parada, arquivada, sem número.
  const sessoes = passo(
    "channel_sessions",
    "uma sessão do provedor site, parada e arquivada, sem número",
    [
      {
        id: sessao,
        organization_id: ORG,
        provider: "site",
        status: "STOPPED",
        archived_at: iso(agora),
        display_name: "Demonstração (sem canal)",
        webhook_secret_encrypted: "\\x00",
        metadata: { demonstracao: true },
      },
    ],
  );

  // 4. Agentes de IA: rascunho e pausados. Agente publicado responde mensagem.
  const AGENTES = [
    {
      chave: "recepcao",
      nome: "Recepção Sorriso",
      descricao: "Atende quem chega, tira dúvida de preço e marca avaliação.",
    },
    {
      chave: "orcamentos",
      nome: "Orçamentos",
      descricao: "Explica o orçamento, as formas de pagamento e o parcelamento.",
    },
    {
      chave: "pos-consulta",
      nome: "Pós-consulta",
      descricao: "Acompanha o paciente depois do procedimento.",
    },
  ] as const;
  const prompt = (nome: string, descricao: string): string =>
    `Você é ${nome}, da ${NOME}. ${descricao} Responda em português, com frases curtas. Agente de demonstração: não está publicado.`;
  const agentes = passo(
    "ai_agents",
    "agentes em rascunho e pausados (nenhum publicado)",
    AGENTES.map((a) => ({
      id: id(`agente:${a.chave}`),
      organization_id: ORG,
      name: a.nome,
      description: a.descricao,
      system_prompt: prompt(a.nome, a.descricao),
      kind: "rag_bot",
      channel: "whatsapp",
      operation_mode: "automatic",
      paused_at: iso(agora),
    })),
  );
  const versoes = passo(
    "ai_agent_versions",
    "a versão 1 de cada agente, em rascunho",
    AGENTES.map((a) => ({
      id: id(`agente-versao:${a.chave}:1`),
      organization_id: ORG,
      agent_id: id(`agente:${a.chave}`),
      version_number: 1,
      status: "draft",
      provider: "anthropic",
      model: ref.modelo,
      system_prompt: prompt(a.nome, a.descricao),
    })),
  );

  // 5. Negócios: já no estado final. Nenhum UPDATE depois.
  const linhasDeNegocio: Array<Linha<"crm_leads">> = [];
  let proximoGerado = NOMEADOS.length;
  for (const etapa of ETAPAS) {
    const daEtapa = NOMEADOS.filter((n) => n.etapa === etapa.slug);
    const faltam = etapa.quantos - daEtapa.length;
    const restoEmReais = etapa.totalEmReais - daEtapa.reduce((soma, n) => soma + n.reais, 0);
    const porNegocio = Math.floor(restoEmReais / faltam / 10) * 10;
    const fechamento = (): Partial<Linha<"crm_leads">> =>
      etapa.ganho
        ? { status: "won", closed_at: iso(antes(agora, 3 * 24 * 60)) }
        : { status: "open" };

    daEtapa.forEach((n, posicao) => {
      linhasDeNegocio.push({
        id: id(`negocio:${n.chave}`),
        organization_id: ORG,
        pipeline_id: ref.funil,
        stage_id: ref.etapa[etapa.slug],
        title: n.negocio,
        contact_id: contato(n.chave),
        value_cents: centavos(n.reais),
        currency: "BRL",
        owner_kind: "user",
        owner_user_id: pessoa(n.dona),
        source: n.origem,
        tags: n.etiquetas,
        position_in_stage: (posicao + 1) * 1000,
        last_activity_at: iso(antes(agora, n.minutosAtras)),
        ...(n.diasParado ? { stage_changed_at: iso(antes(agora, n.diasParado * 24 * 60)) } : {}),
        ...fechamento(),
      });
    });
    for (let i = 0; i < faltam; i += 1) {
      const g = gente[proximoGerado] as Paciente;
      proximoGerado += 1;
      // O último da etapa absorve a sobra, para o total bater com o desenho.
      const reais = i === faltam - 1 ? restoEmReais - porNegocio * (faltam - 1) : porNegocio;
      linhasDeNegocio.push({
        id: id(`negocio:${g.chave}`),
        organization_id: ORG,
        pipeline_id: ref.funil,
        stage_id: ref.etapa[etapa.slug],
        title: g.etiquetas[0] ?? "Avaliação",
        contact_id: contato(g.chave),
        value_cents: centavos(reais),
        currency: "BRL",
        owner_kind: "user",
        owner_user_id: pessoa(g.dona),
        source: g.origem,
        tags: g.etiquetas,
        position_in_stage: (daEtapa.length + i + 1) * 1000,
        last_activity_at: iso(antes(agora, (i + 2) * 180)),
        ...fechamento(),
      });
    }
  }
  const negocios = passo(
    "crm_leads",
    `negócios no funil Pacientes: ${ETAPAS.map((e) => `${e.nome} ${e.quantos}`).join(", ")}`,
    linhasDeNegocio,
  );

  // 6. Conversas e mensagens: 18 esperando resposta, 5 há mais de uma hora.
  const emConversa: Array<{
    chave: string;
    nome: string;
    canal: Canal;
    dona: ChaveDePessoa;
    texto: string;
    minutosAtras: number;
  }> = [
    ...NOMEADOS.map((n) => ({
      chave: n.chave,
      nome: n.nome,
      canal: n.canal,
      dona: n.dona,
      texto: n.ultimaMensagem,
      minutosAtras: n.minutosAtras,
    })),
    ...gente.slice(NOMEADOS.length, NOMEADOS.length + 10).map((g, i) => ({
      chave: g.chave,
      nome: g.nome,
      canal: (i % 4 === 3 ? "instagram" : "whatsapp") as Canal,
      dona: g.dona,
      texto: de(
        [
          "Oi, vocês atendem sábado?",
          "Qual o valor da avaliação?",
          "Posso remarcar minha consulta?",
          "Vocês parcelam no cartão?",
          "Tem horário esta semana?",
        ],
        i,
      ),
      minutosAtras: 12 + i * 9,
    })),
  ];
  const conversas = passo(
    "conversations",
    "conversas abertas, todas com dona (não pedem distribuição)",
    emConversa.map((c) => ({
      id: id(`conversa:${c.chave}`),
      organization_id: ORG,
      contact_id: contato(c.chave),
      channel_session_id: sessao,
      channel: c.canal,
      status: "open",
      assignee_kind: "user",
      assigned_to_user_id: pessoa(c.dona),
      assigned_at: iso(antes(agora, c.minutosAtras + 30)),
      last_message_at: iso(antes(agora, c.minutosAtras)),
      last_inbound_at: iso(antes(agora, c.minutosAtras)),
      last_message_preview: c.texto,
      awaiting_since: iso(antes(agora, c.minutosAtras)),
      unread_count_for_assignee: 1,
      metadata: { demonstracao: true },
    })),
  );
  const linhasDeMensagem: Array<Linha<"messages">> = [];
  for (const c of emConversa) {
    const base = {
      organization_id: ORG,
      conversation_id: id(`conversa:${c.chave}`),
      channel_session_id: sessao,
      contact_id: contato(c.chave),
      type: "text",
      metadata: { historico_importado: true, demonstracao: true },
    };
    const primeiroNome = c.nome.split(" ")[0] ?? c.nome;
    linhasDeMensagem.push(
      {
        ...base,
        id: id(`mensagem:${c.chave}:1`),
        external_id: `demo-sorriso-${c.chave}-1`,
        direction: "inbound",
        status: "received",
        body: "Oi, boa tarde!",
        created_at: iso(antes(agora, c.minutosAtras + 26)),
      },
      {
        ...base,
        id: id(`mensagem:${c.chave}:2`),
        external_id: `demo-sorriso-${c.chave}-2`,
        direction: "outbound",
        status: "read",
        sent_via: "user",
        sent_by_user_id: pessoa(c.dona),
        body: `Oi, ${primeiroNome}! Aqui é da ${NOME}. Como posso ajudar?`,
        created_at: iso(antes(agora, c.minutosAtras + 24)),
        sent_at: iso(antes(agora, c.minutosAtras + 24)),
      },
      {
        ...base,
        id: id(`mensagem:${c.chave}:3`),
        external_id: `demo-sorriso-${c.chave}-3`,
        direction: "inbound",
        status: "received",
        body: c.texto,
        created_at: iso(antes(agora, c.minutosAtras)),
      },
    );
  }
  const mensagens = passo(
    "messages",
    "três mensagens por conversa, marcadas como histórico importado (não geram evento)",
    linhasDeMensagem,
  );

  // 7. Agenda da semana corrente
  const TIPOS = [
    { chave: "avaliacao", nome: "Avaliação", categoria: "consulta", minutos: 60, reais: 350 },
    { chave: "limpeza", nome: "Limpeza", categoria: "procedimento", minutos: 60, reais: 280 },
    {
      chave: "clareamento",
      nome: "Clareamento",
      categoria: "procedimento",
      minutos: 90,
      reais: 890,
    },
    { chave: "retorno", nome: "Retorno", categoria: "retorno", minutos: 60, reais: 0 },
  ] as const;
  type ChaveDoTipo = (typeof TIPOS)[number]["chave"];
  const tipos = passo(
    "calendar_event_types",
    "tipos de horário da clínica, presenciais e sem lembrete",
    TIPOS.map((t, i) => ({
      id: id(`tipo-de-horario:${t.chave}`),
      organization_id: ORG,
      name: t.nome,
      slug: `sorriso-${t.chave}`,
      category: t.categoria,
      duration_minutes: t.minutos,
      default_price_cents: centavos(t.reais),
      location_kind: "in_person",
      reminder_enabled: false,
      position: 10 + i,
    })),
  );
  const HORARIOS: ReadonlyArray<{
    dia: number;
    hora: number;
    minuto: number;
    quem: string;
    tipo: ChaveDoTipo;
    dona: ChaveDePessoa;
    pelaIA?: boolean;
    aguardando?: boolean;
  }> = [
    {
      dia: 0,
      hora: 9,
      minuto: 0,
      quem: "marcos-vieira",
      tipo: "avaliacao",
      dona: "ana",
      pelaIA: true,
    },
    { dia: 0, hora: 10, minuto: 20, quem: "juliana-prado", tipo: "avaliacao", dona: "ana" },
    { dia: 1, hora: 14, minuto: 0, quem: "patricia-lima", tipo: "limpeza", dona: "bia" },
    { dia: 2, hora: 15, minuto: 0, quem: "rafael-costa", tipo: "clareamento", dona: "lucas" },
    {
      dia: 3,
      hora: 10,
      minuto: 0,
      quem: "carla-mendes",
      tipo: "avaliacao",
      dona: "ana",
      pelaIA: true,
    },
    {
      dia: 3,
      hora: 16,
      minuto: 0,
      quem: "bruno-almeida",
      tipo: "avaliacao",
      dona: "ana",
      aguardando: true,
    },
    { dia: 4, hora: 11, minuto: 0, quem: "fernanda-dias", tipo: "retorno", dona: "bia" },
    { dia: 5, hora: 9, minuto: 30, quem: "gustavo-reis", tipo: "avaliacao", dona: "lucas" },
  ];
  const horarios = passo(
    "calendar_appointments",
    "horários da semana corrente (segunda a sábado); os que já passaram entram como realizados",
    HORARIOS.map((h) => {
      const tipo = TIPOS.find((t) => t.chave === h.tipo) as (typeof TIPOS)[number];
      const inicio = naHora(new Date(segunda.getTime() + h.dia * DIA), h.hora, h.minuto);
      const fim = new Date(inicio.getTime() + tipo.minutos * MIN);
      const nome = NOMEADOS.find((n) => n.chave === h.quem)?.nome ?? h.quem;
      const jaPassou = fim.getTime() < agora.getTime();
      return {
        id: id(`horario:${h.dia}:${h.hora}:${h.minuto}:${h.quem}`),
        organization_id: ORG,
        title: `${nome} · ${tipo.nome}`,
        starts_at: iso(inicio),
        ends_at: iso(fim),
        status: jaPassou ? "completed" : h.aguardando ? "pending" : "confirmed",
        contact_id: contato(h.quem),
        event_type_id: id(`tipo-de-horario:${h.tipo}`),
        owner_user_id: pessoa(h.dona),
        location_kind: "in_person",
        source: "ui",
        created_by_kind: h.pelaIA ? "ai" : "user",
        ...(h.pelaIA
          ? { created_by_agent_id: agenteRecepcao }
          : { created_by_user_id: pessoa(h.dona) }),
      };
    }),
  );

  // 8. Tarefas: duas atrasadas, quatro para hoje, uma para amanhã.
  const TAREFAS: ReadonlyArray<{
    chave: string;
    titulo: string;
    quem: string;
    dona: ChaveDePessoa;
    quando: Date;
  }> = [
    {
      chave: "orcamento-implante",
      titulo: "Mandar orçamento do implante",
      quem: "carla-mendes",
      dona: "ana",
      quando: naHora(new Date(hoje.getTime() - DIA), 17),
    },
    {
      chave: "documento-convenio",
      titulo: "Cobrar documento do convênio",
      quem: "gustavo-reis",
      dona: "lucas",
      quando: naHora(new Date(hoje.getTime() - 2 * DIA), 17),
    },
    {
      chave: "confirmar-avaliacao",
      titulo: "Ligar para confirmar avaliação",
      quem: "juliana-prado",
      dona: "ana",
      quando: naHora(hoje, 10),
    },
    {
      chave: "retornar-convenio",
      titulo: "Retornar sobre convênio",
      quem: "bruno-almeida",
      dona: "ana",
      quando: naHora(hoje, 15, 30),
    },
    {
      chave: "fotos-antes-depois",
      titulo: "Enviar fotos do antes e depois",
      quem: "rafael-costa",
      dona: "lucas",
      quando: naHora(hoje, 16),
    },
    {
      chave: "confirmar-limpeza",
      titulo: "Confirmar horário da limpeza",
      quem: "patricia-lima",
      dona: "bia",
      quando: naHora(hoje, 17),
    },
    {
      chave: "lembrar-avaliacao",
      titulo: "Lembrar da avaliação",
      quem: "marcos-vieira",
      dona: "bia",
      quando: naHora(new Date(hoje.getTime() + DIA), 9),
    },
  ];
  const tarefas = passo(
    "crm_tasks",
    "tarefas em aberto: 2 atrasadas, 4 de hoje, 1 de amanhã",
    TAREFAS.map((t) => ({
      id: id(`tarefa:${t.chave}`),
      organization_id: ORG,
      title: t.titulo,
      status: "pending",
      priority: "medium",
      assigned_to: pessoa(t.dona),
      created_by: pessoa("marina"),
      contact_id: contato(t.quem),
      lead_id: id(`negocio:${t.quem}`),
      due_date: iso(t.quando),
    })),
  );

  // 9. Campanhas: pausadas ou concluída, com destinatário em estado final.
  const CAMPANHAS = [
    {
      chave: "reativar-90-dias",
      nome: "Reativar quem sumiu há 90 dias",
      status: "paused",
      texto: `Oi, {primeiro_nome}! Faz tempo que você não vem à ${NOME}. Que tal marcar sua limpeza?`,
      total: 280,
    },
    {
      chave: "lembrete-de-limpeza",
      nome: "Lembrete de limpeza",
      status: "paused",
      texto: "Oi, {primeiro_nome}! Já faz seis meses da sua última limpeza. Quer marcar a próxima?",
      total: 0,
    },
    {
      chave: "avaliacao-de-clareamento",
      nome: "Avaliação de clareamento",
      status: "completed",
      texto:
        "Oi, {primeiro_nome}! Este mês a avaliação de clareamento é por nossa conta. Quer um horário?",
      total: 0,
    },
  ] as const;
  const campanhas = passo(
    "campaigns",
    "campanhas de WhatsApp: duas pausadas e uma concluída (nenhuma em andamento)",
    CAMPANHAS.map((c) => ({
      id: id(`campanha:${c.chave}`),
      organization_id: ORG,
      name: c.nome,
      base_legal: "consent",
      canal: "whatsapp",
      // Campanha de WhatsApp exige uma sessão (trava `campaigns_whatsapp_exige_numero`).
      // É a sessão de demonstração: do provedor site, parada e arquivada.
      channel_session_id: sessao,
      message_mode: "text",
      message_body: c.texto,
      status: c.status,
      created_by: pessoa("marina"),
      started_at: iso(antes(agora, 3 * 24 * 60)),
      ...(c.status === "paused"
        ? { paused_at: iso(antes(agora, 60)) }
        : { completed_at: iso(antes(agora, 20 * 24 * 60)) }),
      ...(c.total
        ? { snapshot_total: c.total, snapshot_eligible: c.total, snapshot_excluded: 0 }
        : {}),
    })),
  );
  // 280 enviadas: 6 só enviadas, 76 entregues, 157 lidas e 41 que responderam.
  const quemRespondeu = ["juliana-prado", "rafael-costa", "patricia-lima", "bruno-almeida"];
  const antigos = gente.filter((g) => !quemRespondeu.includes(g.chave)).reverse();
  const destinatariosDaCampanha = [
    ...gente.filter((g) => quemRespondeu.includes(g.chave)),
    ...antigos,
  ].slice(0, 280);
  const destinatarios = passo(
    "campaign_recipients",
    "destinatários da campanha de reativação, todos em estado final: 41 responderam, 157 leram, 76 receberam, 6 só enviadas",
    destinatariosDaCampanha.map((g, i) => {
      const status = i < 41 ? "replied" : i < 198 ? "read" : i < 274 ? "delivered" : "sent";
      const enviada = antes(agora, 3 * 24 * 60 - i);
      return {
        id: id(`destinatario:reativar-90-dias:${g.chave}`),
        organization_id: ORG,
        campaign_id: id("campanha:reativar-90-dias"),
        contact_id: contato(g.chave),
        recipient_address: g.telefone,
        eligibility_status: "eligible",
        status,
        sent_at: iso(enviada),
        ...(status !== "sent" ? { delivered_at: iso(new Date(enviada.getTime() + MIN)) } : {}),
        ...(status === "read" || status === "replied"
          ? { read_at: iso(new Date(enviada.getTime() + 30 * MIN)) }
          : {}),
        ...(status === "replied"
          ? { replied_at: iso(new Date(enviada.getTime() + 45 * MIN)) }
          : {}),
      };
    }),
  );

  // 10. Caixa do mês: entrou R$ 48.600 em 12 lançamentos, saiu R$ 12.300.
  const contaCaixa = id("conta:caixa");
  const contas = passo("financial_accounts", "a conta do caixa", [
    {
      id: contaCaixa,
      organization_id: ORG,
      name: "Caixa da clínica",
      kind: "cash",
      currency: "BRL",
    },
  ]);
  const ENTRADAS: ReadonlyArray<[string, number]> = [
    ["Implante · Aline Barros", 4_800],
    ["Implante · Caio Duarte", 4_800],
    ["Implante · Débora Ferraz", 4_800],
    ["Implante · Felipe Lacerda", 4_800],
    ["Ortodontia · Gustavo Reis", 6_400],
    ["Ortodontia · Henrique Nogueira", 7_000],
    ["Clareamento · Bruno Almeida", 4_200],
    ["Clareamento · Carla Mendes", 3_800],
    ["Clareamento · Isabela Pacheco", 4_400],
    ["Limpeza · pacote família Queiroz", 1_200],
    ["Limpeza · pacote família Rezende", 1_200],
    ["Limpeza · pacote família Siqueira", 1_200],
  ];
  const SAIDAS: ReadonlyArray<[string, number]> = [
    ["Aluguel da sala", 4_500],
    ["Material odontológico", 3_200],
    ["Laboratório de prótese", 2_600],
    ["Marketing", 1_200],
    ["Energia e internet", 800],
  ];
  const diaDoMes = Number(dataDeSP(agora).slice(8, 10));
  const lancamento = (
    chave: string,
    descricao: string,
    reais: number,
    direcao: "in" | "out",
    ordem: number,
  ): Linha<"financial_entries"> => {
    // Espalha dentro do mês corrente, sem passar de hoje.
    const dia = new Date(hoje.getTime() - (ordem % diaDoMes) * DIA);
    return {
      id: id(`lancamento:${chave}`),
      organization_id: ORG,
      account_id: contaCaixa,
      amount_cents: centavos(reais),
      direction: direcao,
      description: descricao,
      currency: "BRL",
      origin: "manual",
      status: "paid",
      entry_date: dataDeSP(dia),
      paid_at: iso(naHora(dia, 12)),
      created_by_user_id: pessoa("marina"),
    };
  };
  const lancamentos = passo(
    "financial_entries",
    "lançamentos pagos do mês: 12 entradas (R$ 48.600) e 5 saídas (R$ 12.300)",
    [
      ...ENTRADAS.map(([d, v], i) => lancamento(`entrada:${i + 1}`, d, v, "in", i)),
      ...SAIDAS.map(([d, v], i) => lancamento(`saida:${i + 1}`, d, v, "out", i * 2 + 1)),
    ],
  );

  // 11. CRM B2B: empresas parceiras e as pessoas de contato. Sem CNPJ, para
  // nenhuma consulta externa de cadastro ser disparada.
  const PARCEIRAS = [
    { chave: "escola", nome: "Escola Pequeno Mundo", contato: "Helena Prates", cargo: "Diretora" },
    { chave: "academia", nome: "Academia Corpo Ativo", contato: "Rogério Sales", cargo: "Gerente" },
    { chave: "contabil", nome: "Contábil Nova Era", contato: "Simone Farias", cargo: "Sócia" },
  ] as const;
  const empresas = passo(
    "companies",
    "empresas parceiras do CRM B2B, sem CNPJ",
    PARCEIRAS.map((p) => ({
      id: id(`empresa:${p.chave}`),
      organization_id: ORG,
      trade_name: p.nome,
      city: "São Paulo",
      state: "SP",
      created_by: pessoa("marina"),
    })),
  );
  const pessoasB2B = passo(
    "people",
    "a pessoa de contato de cada empresa parceira",
    PARCEIRAS.map((p) => ({
      id: id(`pessoa-b2b:${p.chave}`),
      organization_id: ORG,
      full_name: p.contato,
      created_by: pessoa("marina"),
    })),
  );
  const vinculosB2B = passo(
    "company_people",
    "o vínculo entre a pessoa e a empresa parceira",
    PARCEIRAS.map((p) => ({
      id: id(`vinculo-b2b:${p.chave}`),
      organization_id: ORG,
      company_id: id(`empresa:${p.chave}`),
      person_id: id(`pessoa-b2b:${p.chave}`),
      job_title: p.cargo,
      is_primary: true,
      is_decision_maker: true,
    })),
  );

  // 12. Propostas: todas em rascunho. Proposta enviada tem aviso e vencimento.
  const PROPOSTAS = [
    {
      chave: "implante-carla",
      quem: "carla-mendes",
      titulo: "Implante unitário",
      codigo: "IMP-01",
      reais: 4_800,
    },
    {
      chave: "aparelho-gustavo",
      quem: "gustavo-reis",
      titulo: "Aparelho ortodôntico",
      codigo: "ORT-01",
      reais: 6_400,
    },
    {
      chave: "clareamento-rafael",
      quem: "rafael-costa",
      titulo: "Clareamento",
      codigo: "CLA-01",
      reais: 890,
    },
  ] as const;
  const propostas = passo(
    "crm_proposals",
    "propostas em rascunho, ligadas ao negócio e ao paciente",
    PROPOSTAS.map((p) => ({
      id: id(`proposta:${p.chave}`),
      organization_id: ORG,
      titulo: p.titulo,
      status: "rascunho",
      contact_id: contato(p.quem),
      lead_id: id(`negocio:${p.quem}`),
      destinatario_nome: NOMEADOS.find((n) => n.chave === p.quem)?.nome ?? null,
      moeda: "BRL",
      total_cents: centavos(p.reais),
    })),
  );
  const itensDeProposta = passo(
    "crm_proposal_items",
    "um item por proposta, apontando para o serviço do catálogo",
    PROPOSTAS.map((p) => ({
      id: id(`proposta-item:${p.chave}:1`),
      organization_id: ORG,
      proposal_id: id(`proposta:${p.chave}`),
      position: 1,
      descricao: p.titulo,
      quantidade: 1,
      preco_unitario_cents: centavos(p.reais),
      product_id: produto(p.codigo),
    })),
  );

  // 13. Fluxos: só rascunho. Fluxo ativo inscreve gente e o worker o executa.
  const fluxos = passo(
    "followup_flow_pointers",
    "um fluxo de atendimento e um follow-up, os dois em rascunho",
    [
      {
        id: id("fluxo:menu-da-recepcao"),
        organization_id: ORG,
        name: "Menu da recepção",
        surface: "atendimento",
        status: "draft",
      },
      {
        id: id("fluxo:orcamento-parado"),
        organization_id: ORG,
        name: "Lembrar orçamento parado",
        surface: "followup",
        status: "draft",
      },
    ],
  );

  // 14. Meta do mês: 12 vendas ganhas.
  const metas = passo("crm_metas", "meta do mês: 12 vendas ganhas", [
    {
      id: id(`meta:${dataDeSP(agora).slice(0, 7)}`),
      organization_id: ORG,
      periodo: `${dataDeSP(agora).slice(0, 7)}-01`,
      indicador: "vendas_ganhas",
      alvo: 12,
      created_by: pessoa("marina"),
    },
  ]);

  return [
    produtos,
    contatos,
    sessoes,
    agentes,
    versoes,
    negocios,
    conversas,
    mensagens,
    tipos,
    horarios,
    tarefas,
    campanhas,
    destinatarios,
    contas,
    lancamentos,
    empresas,
    pessoasB2B,
    vinculosB2B,
    propostas,
    itensDeProposta,
    fluxos,
    metas,
  ];
}

// ── Travas ───────────────────────────────────────────────────────────────────

/** Toda linha do plano é da Clínica Sorriso e tem id. Falha antes de gravar. */
function conferirPlano(plano: Passo[]): void {
  const vistos = new Set<string>();
  for (const p of plano) {
    for (const linha of p.linhas as Array<{ id?: string; organization_id?: string }>) {
      if (linha.organization_id !== ORG)
        throw new Error(`${p.tabela}: linha fora da empresa de demonstração`);
      if (!linha.id) throw new Error(`${p.tabela}: linha sem id derivado`);
      if (vistos.has(linha.id)) throw new Error(`${p.tabela}: id repetido (${linha.id})`);
      vistos.add(linha.id);
    }
  }
}

const emLotes = <T>(lista: T[], tamanho = 200): T[][] => {
  const lotes: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) lotes.push(lista.slice(i, i + tamanho));
  return lotes;
};

/**
 * Lotes em que toda linha tem as mesmas colunas.
 *
 * Num lote misto a API preenche com NULL a coluna que falta numa linha, em vez
 * de deixar o padrão do banco valer, e coluna NOT NULL com padrão recusa o
 * NULL. Agrupar por forma é o que o ensaio em Postgres fez.
 */
function lotesDeMesmaForma(
  linhas: Array<Record<string, unknown>>,
): Array<Array<Record<string, unknown>>> {
  const porForma = new Map<string, Array<Record<string, unknown>>>();
  for (const linha of linhas) {
    const forma = Object.keys(linha).sort().join(",");
    porForma.set(forma, [...(porForma.get(forma) ?? []), linha]);
  }
  return [...porForma.values()].flatMap((grupo) => emLotes(grupo));
}

function falhar(mensagem: string): never {
  console.error(`\n[clinica-sorriso] PAROU: ${mensagem}`);
  process.exit(1);
}

// ── Simulação ────────────────────────────────────────────────────────────────

function simular(agora: Date, comoJson: boolean): void {
  const plano = montarPlano(agora, REFERENCIAS_DA_SIMULACAO);
  conferirPlano(plano);
  if (comoJson) {
    console.log(
      JSON.stringify(
        {
          organizacao: { id: ORG, slug: SLUG, nome: NOME },
          equipe: EQUIPE.map((e) => ({ ...e, id: pessoa(e.chave) })),
          plano,
        },
        null,
        2,
      ),
    );
    return;
  }
  const linha = (rotulo: string, valor: string | number): void =>
    console.log(`  ${rotulo.padEnd(26)} ${valor}`);
  console.log("SIMULAÇÃO: nada foi lido nem gravado. Esta é a lista do que --aplicar criaria.\n");
  console.log("Empresa");
  linha("nome", NOME);
  linha("slug", SLUG);
  linha("id", ORG);
  linha("fuso", FUSO);
  linha("número de WhatsApp", "nenhum");
  linha("ajustes da empresa", "interface nova, propostas ligadas, marca de demonstração");
  console.log("\nEquipe (logins sem senha, e-mails @exemplo.test)");
  for (const e of EQUIPE)
    linha(e.nome, `${e.papel === "admin" ? "administradora" : "atendente"}  ${e.email}`);
  console.log('\nFunil padrão da empresa, convertido em "Pacientes"');
  for (const e of ETAPAS)
    linha(
      e.nome,
      `${e.quantos} negócios, R$ ${e.totalEmReais.toLocaleString("pt-BR")}${e.ganho ? " (etapa de ganho)" : ""}`,
    );
  console.log("\nDados");
  let total = 0;
  for (const p of plano) {
    total += p.linhas.length;
    console.log(`  ${String(p.linhas.length).padStart(4)}  ${p.tabela.padEnd(24)} ${p.oQue}`);
  }
  console.log(`  ${String(total).padStart(4)}  linhas ao todo, em ${plano.length} tabelas`);
  console.log(`\nNegócios: ${TOTAL_DE_NEGOCIOS}. Contatos: ${TOTAL_DE_CONTATOS}.`);
  console.log("\nSó com --ligar-modulos (vale para a instalação inteira, todas as empresas)");
  for (const m of MODULOS_DA_INSTALACAO) linha(m.nome, `${m.chave} = ligado`);
  console.log("\nFica de fora");
  console.log(
    "  Financeiro (Comandas) e Honorários: são módulos de tabela. Ligar cria tabelas no banco pela",
  );
  console.log("  função fn_modulo_instalar, para a instalação inteira. Este script não faz isso.");
  console.log("\nPara gravar:  npx tsx scripts/nautilus/clinica-sorriso.ts --aplicar");
  console.log("Para apagar:  npx tsx scripts/nautilus/clinica-sorriso.ts --remover");
}

// ── Gravação ─────────────────────────────────────────────────────────────────

function conectar(): Banco {
  const credenciais = credenciaisSupabaseDeTeste();
  anunciarDestino("clinica-sorriso", credenciais);
  return createClient<Database>(credenciais.url, credenciais.serviceRole, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

type MarcaDeDemonstracao = { script?: string; modulos_ligados?: string[] };

async function lerEmpresa(
  db: Banco,
): Promise<{ existe: boolean; settings: Record<string, unknown> }> {
  const { data: porSlug, error: erroDoSlug } = await db
    .from("organizations")
    .select("id")
    .eq("slug", SLUG)
    .maybeSingle();
  if (erroDoSlug) falhar(`não consegui ler organizations: ${erroDoSlug.message}`);
  if (porSlug && porSlug.id !== ORG)
    falhar(
      `já existe uma empresa com o slug ${SLUG} e outro id. Não é a deste script, então não toco nela.`,
    );
  const { data, error } = await db
    .from("organizations")
    .select("id, slug, settings")
    .eq("id", ORG)
    .maybeSingle();
  if (error) falhar(`não consegui ler organizations: ${error.message}`);
  if (!data) return { existe: false, settings: {} };
  if (data.slug !== SLUG)
    falhar(`o id ${ORG} existe com outro slug (${data.slug}). Não toco nele.`);
  const settings =
    data.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
      ? (data.settings as Record<string, unknown>)
      : {};
  return { existe: true, settings };
}

async function mesclarSettings(db: Banco, patch: Record<string, unknown>): Promise<void> {
  // Escrita de settings só pela função de mescla (cerca settings-da-organizacao-so-por-mescla).
  const { error } = await db.rpc("fn_mesclar_settings_da_organizacao", {
    p_org: ORG,
    p_patch: patch as never,
  });
  if (error) falhar(`não consegui gravar os ajustes da empresa: ${error.message}`);
}

async function aplicar(agora: Date, ligarModulos: boolean): Promise<void> {
  conferirPlano(montarPlano(agora, REFERENCIAS_DA_SIMULACAO));
  const db = conectar();

  // 1. A empresa. `created_by` nulo de propósito: com a cobrança ligada na
  // instalação, o gatilho de trial só age quando há criador que não é o dono
  // da plataforma.
  const antes_ = await lerEmpresa(db);
  if (!antes_.existe) {
    const { error } = await db.from("organizations").insert({
      id: ORG,
      slug: SLUG,
      display_name: NOME,
      legal_name: RAZAO_SOCIAL,
      locale: "pt-BR",
      timezone: FUSO,
      onboarded_at: iso(agora),
      settings: { interface_nova: true },
    });
    if (error) falhar(`não consegui criar a empresa: ${error.message}`);
    console.log(`criada a empresa ${NOME} (${ORG})`);
  } else {
    console.log(`a empresa ${NOME} já existe (${ORG}); sigo só com o que falta`);
  }
  const marca = (antes_.settings.demonstracao ?? {}) as MarcaDeDemonstracao;
  await mesclarSettings(db, {
    interface_nova: true,
    proposals: {
      ...((antes_.settings.proposals as Record<string, unknown> | undefined) ?? {}),
      enabled: true,
    },
    demonstracao: { ...marca, script: SCRIPT, semente: SEMENTE },
  });

  // 2. A equipe
  const senha = process.env.CLINICA_SORRISO_SENHA?.trim();
  for (const e of EQUIPE) {
    const { data: achado } = await db.auth.admin.getUserById(pessoa(e.chave));
    if (achado?.user) {
      if (achado.user.email !== e.email)
        falhar(`o login ${pessoa(e.chave)} existe com outro e-mail. Não toco nele.`);
      if (senha) {
        const { error } = await db.auth.admin.updateUserById(pessoa(e.chave), { password: senha });
        if (error) falhar(`não consegui gravar a senha de ${e.nome}: ${error.message}`);
      }
      continue;
    }
    const { error } = await db.auth.admin.createUser({
      id: pessoa(e.chave),
      email: e.email,
      email_confirm: true,
      user_metadata: { full_name: e.nome, locale: "pt-BR" },
      ...(senha ? { password: senha } : {}),
    });
    if (error) falhar(`não consegui criar o login de ${e.nome}: ${error.message}`);
  }
  console.log(
    senha
      ? "equipe pronta, com a senha do ambiente"
      : "equipe pronta, sem senha (defina CLINICA_SORRISO_SENHA e rode de novo para gravar)",
  );
  {
    const { error } = await db.from("user_organizations").upsert(
      EQUIPE.map((e) => ({
        id: id(`vinculo:${e.chave}`),
        organization_id: ORG,
        user_id: pessoa(e.chave),
        role: e.papel,
        accepted_at: iso(agora),
      })),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (error) falhar(`não consegui vincular a equipe: ${error.message}`);
  }

  // 3. O funil padrão vira "Pacientes", pela mesma função do onboarding.
  const { data: funil, error: erroDoFunil } = await db
    .from("crm_pipelines")
    .select("id, slug")
    .eq("organization_id", ORG)
    .eq("is_default", true)
    .maybeSingle();
  if (erroDoFunil || !funil)
    falhar(`não achei o funil padrão da empresa: ${erroDoFunil?.message ?? "nenhum funil"}`);
  if (funil.slug !== "pacientes") {
    const { data: resposta, error } = await db.rpc("fn_aplicar_quadro_do_onboarding", {
      p_organization_id: ORG,
      p_pipeline_id: funil.id,
      p_nome: "Pacientes",
      p_slug: "pacientes",
      p_etapas: ETAPAS.map((e, i) => ({
        nome: e.nome,
        slug: e.slug,
        position: (i + 1) * 1000,
        is_won: e.ganho,
        is_lost: false,
      })),
    });
    const ok =
      resposta && typeof resposta === "object" && !Array.isArray(resposta) && resposta.ok === true;
    if (error || !ok)
      falhar(`não consegui converter o funil: ${error?.message ?? JSON.stringify(resposta)}`);
  }
  const { data: etapas, error: erroDasEtapas } = await db
    .from("crm_stages")
    .select("id, slug")
    .eq("organization_id", ORG)
    .eq("pipeline_id", funil.id);
  if (erroDasEtapas) falhar(`não consegui ler as etapas: ${erroDasEtapas.message}`);
  const etapa = {} as Record<SlugDaEtapa, string>;
  for (const e of ETAPAS) {
    const achada = (etapas ?? []).find((x) => x.slug === e.slug);
    if (!achada) falhar(`a etapa ${e.nome} não existe no funil. Pare e confira antes de seguir.`);
    etapa[e.slug] = achada.id;
  }

  // 4. O modelo padrão que o gatilho da empresa gravou
  const { settings } = await lerEmpresa(db);
  const llm = settings.llm as { default_model?: unknown } | undefined;
  const modelo =
    typeof llm?.default_model === "string" && llm.default_model
      ? llm.default_model
      : "claude-sonnet-4-6";

  // 5. Os dados
  const plano = montarPlano(agora, { funil: funil.id, etapa, modelo });
  conferirPlano(plano);
  for (const p of plano) {
    for (const lote of lotesDeMesmaForma(p.linhas as Array<Record<string, unknown>>)) {
      const { error } = await db
        .from(p.tabela)
        .upsert(lote as never, { onConflict: "id", ignoreDuplicates: true });
      if (error)
        falhar(
          `${p.tabela}: ${error.message}. O que já entrou fica; rode de novo depois de corrigir, ou --remover.`,
        );
    }
    console.log(`${String(p.linhas.length).padStart(4)}  ${p.tabela}`);
  }

  // 6. Os módulos da instalação, só a pedido
  if (ligarModulos) {
    const chaves = MODULOS_DA_INSTALACAO.map((m) => m.chave);
    const { data: atuais, error } = await db
      .from("platform_config")
      .select("chave, valor")
      .in("chave", chaves);
    if (error) falhar(`não consegui ler os módulos: ${error.message}`);
    const aLigar = chaves.filter(
      (c) => (atuais ?? []).find((a) => a.chave === c)?.valor !== "ligado",
    );
    if (aLigar.length > 0) {
      const { error: erroAoLigar } = await db.from("platform_config").upsert(
        aLigar.map((chave) => ({
          chave,
          valor: "ligado",
          eh_segredo: false,
          semeado_do_env: false,
        })),
        { onConflict: "chave" },
      );
      if (erroAoLigar) falhar(`não consegui ligar os módulos: ${erroAoLigar.message}`);
    }
    const jaLigadosPorMim = marca.modulos_ligados ?? [];
    await mesclarSettings(db, {
      demonstracao: {
        script: SCRIPT,
        semente: SEMENTE,
        modulos_ligados: [...new Set([...jaLigadosPorMim, ...aLigar])],
      },
    });
    console.log(
      aLigar.length > 0
        ? `módulos ligados na instalação: ${aLigar.join(", ")}`
        : "os três módulos já estavam ligados",
    );
  }

  // 7. O que ficou na fila de eventos (só leitura, para o relato)
  const { count } = await db
    .from("event_log")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ORG)
    .eq("status", "pending");
  console.log(`\npronto. Eventos pendentes desta empresa na fila: ${count ?? "não medi"}.`);
}

// ── Remoção ──────────────────────────────────────────────────────────────────

async function remover(agora: Date, desligarModulos: boolean): Promise<void> {
  const db = conectar();
  const { existe, settings } = await lerEmpresa(db);
  const marca = (settings.demonstracao ?? {}) as MarcaDeDemonstracao;
  if (existe && marca.script !== SCRIPT)
    falhar("a empresa existe, mas não tem a marca deste script nos ajustes. Não apago.");

  // Os mesmos ids da gravação, de trás para frente.
  const plano = montarPlano(agora, REFERENCIAS_DA_SIMULACAO).reverse();
  for (const p of plano) {
    let apagadas = 0;
    for (const lote of emLotes(p.linhas.map((l) => (l as { id: string }).id))) {
      // O plano é uma união de tabelas; todas têm `id` e `organization_id`, e o
      // compilador só enxerga isso com uma tabela concreta no lugar da união.
      const tabela = db.from(p.tabela as "contacts");
      const { error, count } = await tabela
        .delete({ count: "exact" })
        .eq("organization_id", ORG)
        .in("id", lote);
      if (error)
        console.warn(
          `  ${p.tabela}: ${error.message} (a exclusão da empresa tenta de novo na cascata)`,
        );
      apagadas += count ?? 0;
    }
    console.log(`${String(apagadas).padStart(4)}  ${p.tabela}`);
  }
  {
    const { error } = await db
      .from("user_organizations")
      .delete()
      .eq("organization_id", ORG)
      .in(
        "id",
        EQUIPE.map((e) => id(`vinculo:${e.chave}`)),
      );
    if (error) console.warn(`  user_organizations: ${error.message}`);
  }
  if (existe) {
    // Negócio criado à mão durante a conferência não está na lista de ids. Ele
    // sai aqui, antes da empresa: apagar negócio cancela as propostas em
    // rascunho dele por gatilho, e esse gatilho quebra dentro da cascata da
    // empresa (ensaiado em 16/11/2026). É a mesma ordem de `fn_excluir_organizacao`.
    const { error: erroDosNegocios } = await db
      .from("crm_leads")
      .delete()
      .eq("organization_id", ORG);
    if (erroDosNegocios) console.warn(`  crm_leads (o que sobrou): ${erroDosNegocios.message}`);
    const { error } = await db.from("organizations").delete().eq("id", ORG).eq("slug", SLUG);
    if (error)
      falhar(
        `não consegui apagar a empresa: ${error.message}. Os logins ficam, para nada ficar órfão. Use a exclusão do painel do dono.`,
      );
    console.log(`apagada a empresa ${NOME}`);
  }
  for (const e of EQUIPE) {
    const { data: achado } = await db.auth.admin.getUserById(pessoa(e.chave));
    if (!achado?.user) continue;
    if (achado.user.email !== e.email)
      falhar(`o login ${pessoa(e.chave)} tem outro e-mail. Não apago.`);
    const { count } = await db
      .from("user_organizations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", pessoa(e.chave));
    if ((count ?? 0) > 0) {
      console.warn(`  ${e.nome}: ainda tem vínculo com alguma empresa; o login fica`);
      continue;
    }
    const { error } = await db.auth.admin.deleteUser(pessoa(e.chave));
    if (error) console.warn(`  ${e.nome}: ${error.message}`);
  }
  const ligadosPorMim = marca.modulos_ligados ?? [];
  if (desligarModulos && ligadosPorMim.length > 0) {
    const { error } = await db
      .from("platform_config")
      .update({ valor: "desligado" })
      .in("chave", ligadosPorMim);
    if (error) falhar(`não consegui desligar os módulos: ${error.message}`);
    console.log(`módulos desligados na instalação: ${ligadosPorMim.join(", ")}`);
  } else if (ligadosPorMim.length > 0) {
    console.log(
      `módulos que este script ligou e continuam ligados: ${ligadosPorMim.join(", ")} (use --desligar-modulos)`,
    );
  }
  console.log("\nremoção concluída.");
}

// ── Entrada ──────────────────────────────────────────────────────────────────

async function principal(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const conhecidos = [
    "--simular",
    "--aplicar",
    "--remover",
    "--json",
    "--ligar-modulos",
    "--desligar-modulos",
  ];
  for (const a of args)
    if (!conhecidos.includes(a)) falhar(`não conheço ${a}. Opções: ${conhecidos.join(", ")}`);
  if (args.has("--aplicar") && args.has("--remover"))
    falhar("escolha --aplicar ou --remover, não os dois.");
  const agora = new Date();
  if (args.has("--aplicar")) return aplicar(agora, args.has("--ligar-modulos"));
  if (args.has("--remover")) return remover(agora, args.has("--desligar-modulos"));
  simular(agora, args.has("--json"));
}

principal().catch((erro: unknown) => falhar(erro instanceof Error ? erro.message : String(erro)));
