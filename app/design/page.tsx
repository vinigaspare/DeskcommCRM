"use client";

/**
 * NAUTILUS: a vitrine do design, na base E ("Vidro Apple").
 *
 * Uma página só, de cima para baixo: o destaque (os dois azuis lado a lado),
 * cores, cantos, sombra, vidro, tipo, ícones, o cabeçalho da tela e cada
 * componente da fundação com os estados dele. A fonte de estilo é o `DESIGN.md`
 * da raiz; esta página é a prova viva do que ele descreve.
 *
 * As cores são lidas do CSS na hora, então o valor mostrado é o que a tela usa,
 * nunca uma cópia que envelhece. Só o tema claro: o escuro não foi desenhado
 * (`lib/tema-fixo.ts`). Página de quem constrói, fora do menu: o texto fica em
 * português.
 */
import * as React from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { CabecalhoDaTela } from "@/components/nautilus/CabecalhoDaTela";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { IndicadorDePassos } from "@/components/nautilus/IndicadorDePassos";
import { Accordion } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Command } from "@/components/ui/command";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Drawer, DrawerClose, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ItemDaLinhaDoTempo, LinhaDoTempo } from "@/components/ui/linha-do-tempo";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { AnelDeProgresso, BarraDeProgresso } from "@/components/ui/progresso";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { BarraDeAcoesEmMassa, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import * as Icones from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const GRAUS = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];

const CORES: Array<{ grupo: string; tokens: string[] }> = [
  { grupo: "Fundo e superfície", tokens: ["bg", "surface", "surface-elevated", "overlay", "trilho"] },
  { grupo: "Texto", tokens: ["text", "text-muted", "text-subtle"] },
  { grupo: "Borda", tokens: ["border", "border-strong"] },
  { grupo: "Papéis do destaque", tokens: ["accent", "accent-hover", "accent-soft", "accent-fg"] },
  { grupo: "Sucesso e alerta", tokens: ["success", "success-bg", "success-fg", "warning", "warning-bg", "warning-fg"] },
  { grupo: "Erro, informação e neutro", tokens: ["error", "error-bg", "error-fg", "info", "info-bg", "info-fg", "neutro-bg", "neutro-fg"] },
];

const CANTOS: Array<{ token: string; uso: string }> = [
  { token: "sm", uso: "caixa de seleção, célula" },
  { token: "md", uso: "campo, item de menu" },
  { token: "lg", uso: "menu suspenso, quadrado de ícone" },
  { token: "xl", uso: "cartão" },
  { token: "2xl", uso: "menu lateral, folha, janela" },
  { token: "full", uso: "botão, busca, selo" },
];

const SOMBRAS: Array<{ token: string; uso: string }> = [
  { token: "xs", uso: "controle segmentado" },
  { token: "sm", uso: "cartão" },
  { token: "md", uso: "menu suspenso" },
  { token: "lg", uso: "vidro que flutua" },
  { token: "xl", uso: "janela que bloqueia" },
];

const PAPEIS_DE_TIPO: Array<{ classe: string; nome: string; exemplo: string }> = [
  { classe: "ds-titulo-de-tela", nome: "Título de tela, 34 px, 700", exemplo: "Conversas" },
  { classe: "ds-saudacao", nome: "Saudação, 22 px, 500", exemplo: "Boa tarde, Marina" },
  { classe: "ds-titulo-de-cartao", nome: "Título de cartão, 20 px, 600", exemplo: "Esperando resposta" },
  { classe: "text-[15px] leading-normal", nome: "Corpo, 15 px, 400", exemplo: "Quero agendar limpeza para sábado" },
  { classe: "text-[15px] font-semibold leading-normal", nome: "Corpo forte, 15 px, 600", exemplo: "Juliana Prado" },
  { classe: "text-[13px] leading-snug text-text-muted", nome: "Secundário, 13 px, 400", exemplo: "81% da meta de R$ 60.000" },
  { classe: "text-xs font-medium", nome: "Rótulo pequeno, 12 px, 500", exemplo: "5 há mais de 1 hora" },
];

const semInscricao = () => () => undefined;

/** O valor do token, lido do CSS que a página carregou. */
function useValorDoToken(token: string, prefixo = "--color-"): string {
  return React.useSyncExternalStore(
    semInscricao,
    () => getComputedStyle(document.documentElement).getPropertyValue(`${prefixo}${token}`).trim(),
    () => "",
  );
}

function Secao({ id, titulo, descricao, children }: { id: string; titulo: string; descricao?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div>
        <h2 id={id} className="ds-titulo-de-cartao text-text">
          {titulo}
        </h2>
        {descricao ? <p className="mt-1 max-w-3xl text-[15px] leading-normal text-text-muted">{descricao}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** O cartão da vitrine: o próprio `Card` da base E, com um título pequeno. */
function Cartao({ titulo, children, className }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    // `min-w-0`: item de grade nasce com largura mínima igual ao conteúdo, e uma
    // tabela larga empurraria a página inteira para o lado no celular.
    <Card className={cn("min-w-0", className)}>
      <div className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
        <h3 className="text-[15px] font-semibold text-text">{titulo}</h3>
        {children}
      </div>
    </Card>
  );
}

function Cor({ token }: { token: string }) {
  const valor = useValorDoToken(token);
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="size-10 shrink-0 rounded-md border border-border" style={{ background: `var(--color-${token})` }} />
      <span className="flex min-w-0 flex-col">
        <code className="truncate text-xs text-text">{token}</code>
        <span className="truncate font-mono text-xs text-text-muted">{valor}</span>
      </span>
    </div>
  );
}

function Grau({ grau }: { grau: string }) {
  const valor = useValorDoToken(`accent-${grau}`);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span aria-hidden className="h-12 rounded-md" style={{ background: `var(--color-accent-${grau})` }} />
      <code className="text-xs text-text">{grau}</code>
      <span className="truncate font-mono text-[11px] text-text-muted">{valor}</span>
    </div>
  );
}

/**
 * Os dois azuis do plano, no item ativo do menu e no botão. O da esquerda é o
 * azul do desenho (grau 500) com texto branco pequeno em cima; o da direita é o
 * grau 600, o que a base usa para preenchimento com texto pequeno.
 */
function DoisAzuis() {
  const azul = useValorDoToken("accent-500");
  const cheio = useValorDoToken("accent-600");
  const lados = [
    { nome: "Azul do desenho (grau 500)", valor: azul, razao: "3,65:1", veredito: "Abaixo de 4,5:1 para texto pequeno", fundo: "bg-accent-500", aprovado: false },
    { nome: "Azul do preenchimento (grau 600)", valor: cheio, razao: "4,70:1", veredito: "Passa de 4,5:1. É o que está no código", fundo: "bg-accent", aprovado: true },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {lados.map((l) => (
        <Cartao key={l.nome} titulo={l.nome}>
          <p className="font-mono text-xs text-text-muted">
            {l.valor} · branco em cima: {l.razao}
          </p>
          <div className="ds-vidro flex max-w-[244px] flex-col gap-1 rounded-2xl p-3">
            <div className={`flex h-11 items-center gap-3 rounded-full px-3.5 text-[15px] font-semibold text-accent-foreground shadow-xs ${l.fundo}`}>
              <Icones.House size={22} aria-hidden />
              Início
            </div>
            <div className="flex h-11 items-center gap-3 rounded-full px-3.5 text-[15px] text-text">
              <Icones.ChatsCircle size={22} aria-hidden />
              Conversas
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium text-accent-foreground shadow-xs ${l.fundo}`}>
              <Icones.Plus size={16} weight="bold" aria-hidden />
              Criar
            </span>
            <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums text-accent-foreground ${l.fundo}`}>5</span>
          </div>
          <Badge variant={l.aprovado ? "success" : "warning"} className="self-start">
            {l.veredito}
          </Badge>
        </Cartao>
      ))}
    </div>
  );
}

const CONTATOS = [
  { id: "juliana", nome: "Juliana Prado", previa: "Quero agendar limpeza para sábado", tempo: "2 min", valor: 1250 },
  { id: "rafael", nome: "Rafael Costa", previa: "Quanto custa o clareamento?", tempo: "8 min", valor: 890 },
  { id: "patricia", nome: "Patrícia Lima", previa: "Áudio 0:42", tempo: "15 min", valor: 4800 },
  { id: "bruno", nome: "Bruno Almeida", previa: "Vocês aceitam convênio?", tempo: "32 min", valor: 320 },
];

const PASSOS = [
  { id: "conectar", rotulo: "Conectar" },
  { id: "testar", rotulo: "Testar com a equipe" },
  { id: "liberar", rotulo: "Liberar ao público" },
  { id: "acompanhar", rotulo: "Acompanhar" },
] as const;

function Iniciais({ nome }: { nome: string }) {
  const letras = nome.split(" ").slice(0, 2).map((p) => p[0]).join("");
  return <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent-700">{letras}</span>;
}

const dinheiro = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const COMANDOS = [
  { id: "inicio", rotulo: "Ir para o Início", grupo: "Ir para", aoEscolher: () => undefined },
  { id: "conversas", rotulo: "Ir para Conversas", grupo: "Ir para", aoEscolher: () => undefined },
  { id: "ajustes", rotulo: "Abrir Configurações", grupo: "Ir para", palavras: "ajustes", aoEscolher: () => undefined },
  { id: "contato", rotulo: "Novo contato", grupo: "Criar", palavras: "cliente", aoEscolher: () => undefined },
  { id: "tarefa", rotulo: "Nova tarefa", grupo: "Criar", aoEscolher: () => undefined },
];

export default function VitrineDoDesign() {
  const [email, setEmail] = React.useState("contato@");
  const [plano, setPlano] = React.useState("mensal");
  const [dia, setDia] = React.useState<Date | null>(null);
  const [periodo, setPeriodo] = React.useState<"hoje" | "semana" | "mes">("hoje");
  const [selecionados, setSelecionados] = React.useState<string[]>(["juliana", "rafael"]);
  const [passo, setPasso] = React.useState<(typeof PASSOS)[number]["id"]>("liberar");
  const tagDeIdioma = useTagDeIdioma();
  const erroDoEmail = /@.+\..+/.test(email) ? undefined : "Falta o domínio depois do @, como empresa.com.br.";
  const alternar = (id: string) => setSelecionados((atual) => (atual.includes(id) ? atual.filter((i) => i !== id) : [...atual, id]));
  const todos = selecionados.length === CONTATOS.length;

  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
        <p className="ds-saudacao">Nautilus CRM</p>
        <h1 className="ds-titulo-de-tela mt-1">Base E, Vidro Apple</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-normal text-text-muted">
          Tokens, tipo, ícones e componentes da fundação. Só o tema claro. A fonte de estilo é o DESIGN.md da raiz do
          repositório.
        </p>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-8 sm:px-6">
        <Secao
          id="destaque"
          titulo="Destaque: os dois azuis"
          descricao="O azul do desenho com texto branco pequeno em cima fica abaixo do contraste mínimo. Por isso o preenchimento usa o grau mais escuro da mesma régua, e o azul do desenho fica nas barras, no anel de progresso, nos pontos, no foco e no ícone ativo. A cor que a empresa cadastra troca a régua inteira."
        >
          <DoisAzuis />
          <Cartao titulo="Régua de destaque, do 50 ao 950">
            <div className="flex gap-2 overflow-x-auto">
              {GRAUS.map((g) => (
                <Grau key={g} grau={g} />
              ))}
            </div>
          </Cartao>
        </Secao>

        <Secao id="cores" titulo="Cores" descricao="Cada cor é um token. A tela usa o nome (bg-surface, text-text-muted), nunca o valor.">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {CORES.map((g) => (
              <Cartao key={g.grupo} titulo={g.grupo}>
                <div className="flex flex-col gap-3">
                  {g.tokens.map((token) => (
                    <Cor key={token} token={token} />
                  ))}
                </div>
              </Cartao>
            ))}
          </div>
        </Secao>

        <Secao id="forma" titulo="Cantos, sombra e vidro" descricao="Cartão usa sombra e não usa borda. Vidro só na camada que flutua: menu, busca, controles e folhas. Dado fica em cartão branco sólido.">
          <div className="grid gap-4 lg:grid-cols-3">
            <Cartao titulo="Cantos">
              <div className="grid grid-cols-3 gap-3">
                {CANTOS.map((c) => (
                  <div key={c.token} className="flex flex-col items-center gap-1 text-center">
                    <span aria-hidden className="size-14 bg-surface-elevated" style={{ borderRadius: `var(--radius-${c.token})` }} />
                    <code className="text-xs text-text">{c.token}</code>
                    <span className="text-[11px] leading-tight text-text-muted">{c.uso}</span>
                  </div>
                ))}
              </div>
            </Cartao>
            <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-bg p-1">
              <h3 className="px-1 text-[15px] font-semibold text-text">Sombra</h3>
              <div className="grid grid-cols-2 gap-4 p-1 sm:grid-cols-3 lg:grid-cols-2">
                {SOMBRAS.map((sombra) => (
                  <div key={sombra.token} className="flex flex-col gap-1 rounded-lg bg-surface p-3" style={{ boxShadow: `var(--shadow-${sombra.token})` }}>
                    <code className="text-xs text-text">shadow-{sombra.token}</code>
                    <span className="text-[11px] leading-tight text-text-muted">{sombra.uso}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-bg p-1">
              <h3 className="px-1 text-[15px] font-semibold text-text">Vidro</h3>
              {/* Linhas de texto por baixo, para o desfoque aparecer. */}
              <div className="relative min-h-56 overflow-hidden rounded-xl bg-surface p-4 shadow-sm">
                <p aria-hidden className="text-[15px] font-semibold leading-relaxed text-accent-700">
                  Juliana Prado quer agendar limpeza para sábado. Rafael Costa perguntou o preço do clareamento. Patrícia
                  Lima mandou um áudio. Bruno Almeida perguntou do convênio. Marcos Vieira confirmou a avaliação.
                </p>
                <div className="ds-vidro absolute inset-x-6 top-5 rounded-lg p-3 text-[13px] font-medium text-text">vidro, 72% de branco</div>
                <div data-vidro="forte" className="ds-vidro absolute inset-x-6 top-24 rounded-lg p-3 text-[13px] font-medium text-text">
                  vidro forte, 86%: folha e gaveta
                </div>
              </div>
            </div>
          </div>
        </Secao>

        <Secao id="tipo" titulo="Tipo" descricao="SF Pro no Mac e no iPhone, Inter no Windows e no Android. A Inter só é baixada onde a SF não existe. Número grande em peso leve, sempre com algarismo tabular.">
          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Papéis">
              <div className="flex flex-col gap-3">
                {PAPEIS_DE_TIPO.map((papel) => (
                  <div key={papel.nome} className="flex flex-col gap-0.5">
                    <code className="text-xs text-text-muted">{papel.nome}</code>
                    <span className={papel.classe}>{papel.exemplo}</span>
                  </div>
                ))}
              </div>
            </Cartao>
            <Cartao titulo="Números">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[13px] text-text-muted">Novos contatos</p>
                  {/* `div`, e não parágrafo: o selo é um `div`, e `div` dentro de `p` quebra a hidratação. */}
                  <div className="mt-1 flex items-center gap-3">
                    <span className="ds-numero-grande">23</span>
                    <Badge variant="success">+35%</Badge>
                  </div>
                </div>
                <div>
                  <p className="text-[13px] text-text-muted">Esperando resposta</p>
                  <p className="ds-numero-grande mt-1">18</p>
                  <Badge variant="warning" className="mt-2">
                    5 há mais de 1 hora
                  </Badge>
                </div>
                <div className="col-span-2 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] text-text-muted">Faturado no mês</p>
                    <p className="ds-numero-medio mt-1">R$ 48.720</p>
                    <p className="text-[13px] text-text-muted">81% da meta de R$ 60.000</p>
                  </div>
                  <AnelDeProgresso valor={81} rotulo="Meta do mês">
                    81%
                  </AnelDeProgresso>
                </div>
              </div>
            </Cartao>
          </div>
        </Secao>

        <Secao id="cabecalho" titulo="Cabeçalho da tela" descricao="Um componente só: título grande, abas da área em controle segmentado com contador, estado das conexões e o botão principal. Saudação e data só no Início. No celular as abas vão para a segunda linha.">
          <div className="flex flex-col gap-4">
            <div className="rounded-xl bg-bg py-2 ring-1 ring-border">
              <CabecalhoDaTela
                titulo="Conversas"
                tituloComo="div"
                rotuloDasAbas="Telas de Conversas (exemplo)"
                abas={[
                  { href: "#cabecalho", rotulo: "Conversas", ativa: true, contador: <Badge className="px-1.5">5</Badge> },
                  { href: "#cabecalho", rotulo: "Chat da equipe", ativa: false, contador: <Badge className="px-1.5">2</Badge> },
                  { href: "#cabecalho", rotulo: "Respostas rápidas", ativa: false },
                  { href: "#cabecalho", rotulo: "Conexões", ativa: false },
                ]}
                conexoes={[
                  { rotulo: "WhatsApp conectado", estado: "ok" },
                  { rotulo: "Instagram instável", estado: "atencao" },
                ]}
                acao={
                  // No celular o botão principal fica só com o ícone: o título precisa do lugar.
                  <Button onClick={() => undefined} className="max-md:w-11 max-md:px-0">
                    <Icones.Plus weight="bold" aria-hidden />
                    <span className="max-md:sr-only">Nova conversa</span>
                  </Button>
                }
              />
            </div>
            <div className="rounded-xl bg-bg py-2 ring-1 ring-border">
              <CabecalhoDaTela titulo="Início" tituloComo="div" saudacao="Boa tarde, Marina" data="Sábado, 14 de novembro" />
            </div>
          </div>
        </Secao>

        <Secao id="icones" titulo="Ícones">
          <p className="max-w-2xl text-[15px] text-text-muted">
            Uma família só (Phosphor), de linha, sempre importada de lib/ui/icons. São {Object.keys(Icones).length} ícones.
          </p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {Object.entries(Icones)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([nome, Icone]) => {
                const Componente = Icone as React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
                return (
                  <li key={nome} className="flex min-w-0 items-center gap-2 rounded-md bg-surface px-2 py-2">
                    <Componente aria-hidden className="size-5 shrink-0 text-text" />
                    <code className="truncate text-xs text-text-muted">{nome}</code>
                  </li>
                );
              })}
          </ul>
        </Secao>

        <Secao id="componentes" titulo="Componentes" descricao="Passe o mouse, aperte e use a tecla Tab para ver hover, pressionado e foco. Desligado, carregando, erro e vazio estão desenhados.">
          <div className="grid gap-4 md:grid-cols-2">
            <Cartao titulo="Botão">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => undefined}>Salvar</Button>
                <Button variant="secondary" onClick={() => undefined}>
                  Duplicar
                </Button>
                <Button variant="outline" onClick={() => undefined}>
                  Cancelar
                </Button>
                <Button variant="ghost" onClick={() => undefined}>
                  Ver mais
                </Button>
                <Button variant="destructive" onClick={() => undefined}>
                  Excluir
                </Button>
                <Button variant="link" onClick={() => undefined}>
                  Abrir ajuda
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled title="Desligado: falta preencher o nome">
                  Desligado
                </Button>
                <Button carregando onClick={() => undefined}>
                  Salvando
                </Button>
                <Button variant="secondary" carregando onClick={() => undefined}>
                  Enviando
                </Button>
                <Button size="icon" aria-label="Nova conversa" onClick={() => undefined}>
                  <Icones.Plus weight="bold" aria-hidden />
                </Button>
              </div>
            </Cartao>

            <Cartao titulo="Campo">
              <Field label="Nome do negócio" hint="Aparece para a equipe e nos relatórios.">
                <Input defaultValue="Clínica Sorriso" />
              </Field>
              <Field label="E-mail da empresa" hint="Usamos para avisos de cobrança." error={erroDoEmail} required>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="CNPJ" hint="Desligado: só o dono da conta troca.">
                <Input disabled defaultValue="12.345.678/0001-90" />
              </Field>
            </Cartao>

            <Cartao titulo="Selo">
              <div className="flex flex-wrap gap-2">
                <Badge variant="success">+35%</Badge>
                <Badge variant="warning">5 há mais de 1 hora</Badge>
                <Badge variant="neutral">Rascunho</Badge>
                <Badge>IA atendendo</Badge>
                <Badge variant="error">Atrasado</Badge>
                <Badge variant="info">Em andamento</Badge>
                <Badge variant="outline">Sem etiqueta</Badge>
              </div>
            </Cartao>

            <Cartao titulo="Controle segmentado">
              <ControleSegmentado
                rotulo="Período"
                valor={periodo}
                onMudar={setPeriodo}
                opcoes={[
                  { id: "hoje", rotulo: "Hoje" },
                  { id: "semana", rotulo: "Semana", contador: 12 },
                  { id: "mes", rotulo: "Mês", desligada: true },
                ]}
              />
              <ControleSegmentado
                rotulo="Período, carregando"
                valor="hoje"
                onMudar={() => undefined}
                carregando
                opcoes={[
                  { id: "hoje", rotulo: "Carregando" },
                  { id: "semana", rotulo: "Semana" },
                ]}
              />
              <Tabs defaultValue="dados">
                <TabsList>
                  <TabsTrigger value="dados">Dados</TabsTrigger>
                  <TabsTrigger value="negocios">Negócios</TabsTrigger>
                  <TabsTrigger value="historico">Histórico</TabsTrigger>
                </TabsList>
                <TabsContent value="dados" className="text-[13px] text-text-muted">
                  As abas de dentro de uma tela usam o mesmo desenho.
                </TabsContent>
                <TabsContent value="negocios" className="text-[13px] text-text-muted">
                  Os negócios abertos com ele.
                </TabsContent>
                <TabsContent value="historico" className="text-[13px] text-text-muted">
                  Tudo o que aconteceu, em ordem.
                </TabsContent>
              </Tabs>
            </Cartao>

            <div className="flex min-w-0 flex-col gap-3">
              <h3 className="text-[15px] font-semibold text-text">Cartão</h3>
              <Card>
                <CardHeader>
                  <CardTitle>Resumo da IA</CardTitle>
                  <CardDescription>Branco sólido, canto de 22 px, sombra suave e nenhuma borda.</CardDescription>
                </CardHeader>
                <CardContent className="text-[15px] leading-normal">
                  23 novos contatos hoje, 35% a mais que ontem. 5 pessoas esperam há mais de 1 hora.
                </CardContent>
              </Card>
            </div>

            <div className="flex min-w-0 flex-col gap-3">
              <h3 className="text-[15px] font-semibold text-text">Lista agrupada</h3>
              <ListaAgrupada aria-label="Esperando resposta">
                {CONTATOS.map((c, i) => (
                  <LinhaDaLista
                    key={c.id}
                    inicio={<Iniciais nome={c.nome} />}
                    titulo={c.nome}
                    descricao={c.previa}
                    fim={c.tempo}
                    href="#componentes"
                    selecionada={i === 0}
                    desligada={i === 3}
                  />
                ))}
              </ListaAgrupada>
              <ListaAgrupada aria-label="Lista carregando" carregando linhasNoEsqueleto={2}>
                {null}
              </ListaAgrupada>
              <ListaAgrupada
                aria-label="Lista vazia"
                vazio={<EmptyState icon={Icones.ChatCircle} headline="Ninguém esperando" subcopy="Quando alguém escrever, aparece aqui." />}
              >
                {[]}
              </ListaAgrupada>
            </div>

            <Cartao titulo="Tabela com ações em massa" className="md:col-span-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Selecionar todos"
                        checked={todos}
                        indeterminate={selecionados.length > 0 && !todos}
                        onChange={() => setSelecionados(todos ? [] : CONTATOS.map((c) => c.id))}
                      />
                    </TableHead>
                    <TableHead>Contato</TableHead>
                    <TableHead>Última mensagem</TableHead>
                    <TableHead numerico>Valor em aberto</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {CONTATOS.map((c) => (
                    <TableRow key={c.id} data-state={selecionados.includes(c.id) ? "selected" : undefined}>
                      <TableCell>
                        <Checkbox aria-label={`Selecionar ${c.nome}`} checked={selecionados.includes(c.id)} onChange={() => alternar(c.id)} />
                      </TableCell>
                      <TableCell className="font-semibold">{c.nome}</TableCell>
                      <TableCell className="text-text-muted">{c.previa}</TableCell>
                      <TableCell numerico>{dinheiro(c.valor)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <BarraDeAcoesEmMassa selecionados={selecionados.length} rotulo="selecionados" rotuloLimpar="Limpar" onLimpar={() => setSelecionados([])}>
                <Button size="sm" variant="secondary" onClick={() => undefined}>
                  <Icones.Tag aria-hidden />
                  Etiquetar
                </Button>
                <Button size="sm" variant="secondary" onClick={() => undefined}>
                  <Icones.PaperPlaneTilt aria-hidden />
                  Mandar retorno
                </Button>
              </BarraDeAcoesEmMassa>
              {selecionados.length === 0 ? <p className="text-[13px] text-text-muted">Marque uma linha para a barra de ações aparecer.</p> : null}
            </Cartao>

            <Cartao titulo="Gaveta lateral, folha e janela">
              <p className="text-[13px] text-text-muted">
                A gaveta abre ao lado sem escurecer o fundo. No celular vira folha, que sobe de baixo e acompanha o dedo pela
                alça. A janela bloqueia e escurece.
              </p>
              <div className="flex flex-wrap gap-2">
                <Drawer modal={false}>
                  <DrawerTrigger asChild>
                    <Button variant="outline">Abrir gaveta ou folha</Button>
                  </DrawerTrigger>
                  <DrawerContent
                    paralela
                    titulo="Juliana Prado"
                    descricao="(11) 98765-4321"
                    rodape={
                      <DrawerClose asChild>
                        <Button>Mandar retorno</Button>
                      </DrawerClose>
                    }
                  >
                    <div className="flex flex-col gap-3 py-2 text-[15px]">
                      <p>Quer limpeza no sábado às 9h e perguntou o preço.</p>
                      <label className="flex items-center gap-2">
                        <Checkbox defaultChecked /> Só as minhas
                      </label>
                    </div>
                  </DrawerContent>
                </Drawer>
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline">Abrir painel que bloqueia</Button>
                  </SheetTrigger>
                  <SheetContent>
                    <SheetTitle>Filtrar conversas</SheetTitle>
                    <SheetDescription>Este painel escurece o fundo: a tarefa precisa terminar.</SheetDescription>
                  </SheetContent>
                </Sheet>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline">Abrir janela</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Excluir a conversa?</DialogTitle>
                      <DialogDescription>O histórico sai da lista da equipe.</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button variant="destructive" onClick={() => undefined}>
                        Excluir
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </Cartao>

            <Cartao titulo="Linha do tempo">
              <LinhaDoTempo aria-label="Agenda de hoje">
                <ItemDaLinhaDoTempo hora="9h" feito>
                  Marcos Vieira · Avaliação
                </ItemDaLinhaDoTempo>
                <ItemDaLinhaDoTempo hora="10h30" atual href="#componentes">
                  Juliana Prado · Limpeza
                </ItemDaLinhaDoTempo>
                <ItemDaLinhaDoTempo hora="14h">Fernanda Dias · Clareamento</ItemDaLinhaDoTempo>
              </LinhaDoTempo>
              <LinhaDoTempo aria-label="Agenda carregando" carregando>
                {null}
              </LinhaDoTempo>
            </Cartao>

            <Cartao titulo="Barra e anel de progresso">
              <div className="flex flex-col gap-3">
                {[
                  { nome: "Novo contato", valor: 64 },
                  { nome: "Qualificado", valor: 31 },
                  { nome: "Orçamento", valor: 17 },
                ].map((etapa) => (
                  <div key={etapa.nome} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-3 text-[15px]">
                    <span>{etapa.nome}</span>
                    <BarraDeProgresso valor={etapa.valor} maximo={64} rotulo={etapa.nome} />
                    <span className="text-right tabular-nums">{etapa.valor}</span>
                  </div>
                ))}
                <div className="grid grid-cols-[7rem_1fr_2rem] items-center gap-3 text-[15px] text-text-muted">
                  <span>Carregando</span>
                  <BarraDeProgresso rotulo="Carregando" />
                  <span />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <AnelDeProgresso valor={81} rotulo="Meta do mês">
                  81%
                </AnelDeProgresso>
                <AnelDeProgresso valor={100} tom="sucesso" rotulo="Meta batida">
                  100%
                </AnelDeProgresso>
                <AnelDeProgresso valor={34} tom="alerta" rotulo="Atrás da meta">
                  34%
                </AnelDeProgresso>
                <AnelDeProgresso rotulo="Carregando" />
              </div>
            </Cartao>

            <Cartao titulo="Régua de passos">
              <IndicadorDePassos
                rotulo="Passos para ligar o canal"
                passos={PASSOS}
                atual={passo}
                liberado={(id) => id !== "acompanhar"}
                onIr={setPasso}
              />
              <p className="text-[13px] text-text-muted">O último passo está desligado até o canal ser liberado.</p>
            </Cartao>

            <Cartao titulo="Estado vazio">
              <EmptyState
                icon={Icones.CalendarBlank}
                headline="Nenhum horário hoje"
                subcopy="Marque o primeiro horário para ele aparecer aqui."
                primary={{ label: "Marcar horário", href: "#componentes" }}
              />
            </Cartao>

            <Cartao titulo="Caixa de seleção e interruptor">
              <label className="flex items-center gap-2 text-[15px]">
                <Checkbox defaultChecked /> Avisar a equipe por e-mail
              </label>
              <label className="flex items-center gap-2 text-[15px]">
                <Checkbox indeterminate /> Todos os canais (parte marcada)
              </label>
              <label className="flex items-center gap-2 text-[15px]">
                <Checkbox disabled /> Opção desligada
              </label>
              <label className="flex items-center gap-2 text-[15px]">
                <Switch defaultChecked /> IA responde fora do horário
              </label>
            </Cartao>

            <Cartao titulo="Opção única">
              <RadioGroup aria-label="Plano" value={plano} onValueChange={setPlano}>
                <RadioGroupItem value="mensal" label="Mensal" />
                <RadioGroupItem value="anual" label="Anual" description="Dois meses sem pagar." />
                <RadioGroupItem value="teste" label="Teste grátis" disabled />
              </RadioGroup>
            </Cartao>

            <Cartao titulo="Trilha de navegação">
              <Breadcrumb
                rotulo="Você está em"
                partes={[
                  { rotulo: "Configurações", href: "/app/settings" },
                  { rotulo: "Sua empresa", href: "/app/settings/tenant" },
                  { rotulo: "Marca" },
                ]}
              />
            </Cartao>

            <Cartao titulo="Sanfona">
              <Accordion
                partes={[
                  { id: "horarios", titulo: "Horários de atendimento", conteudo: "Segunda a sexta, das 8h às 18h." },
                  { id: "endereco", titulo: "Endereço", conteudo: "Rua das Flores, 120, Centro." },
                  { id: "pagamento", titulo: "Formas de pagamento", conteudo: "Pix, cartão e boleto." },
                ]}
                abertasNoInicio={["horarios"]}
              />
            </Cartao>

            <Cartao titulo="Comando">
              <Command
                itens={COMANDOS}
                rotulo="Buscar uma ação"
                placeholder="Digite o que quer fazer"
                vazio="Nenhuma ação com esse nome."
                contagem={(n) => (n === 1 ? "1 ação" : `${n} ações`)}
              />
            </Cartao>

            <Cartao titulo="Calendário">
              <Calendar value={dia} onSelect={setDia} disabled={(d) => d.getDay() === 0} />
              <p className="text-xs text-text-muted" aria-live="polite">
                {dia ? `Escolhido: ${dia.toLocaleDateString(tagDeIdioma)}` : "Nenhum dia escolhido. Domingos ficam desligados."}
              </p>
            </Cartao>

            <Cartao titulo="Esqueleto de carregamento">
              <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "formulario", campos: 2 }]} />
            </Cartao>
          </div>
        </Secao>
      </main>
    </div>
  );
}
