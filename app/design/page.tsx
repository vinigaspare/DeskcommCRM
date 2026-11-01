"use client";

/**
 * NAUTILUS: a vitrine do design (passo 1.4 do pós-virada).
 *
 * Uma página só, de cima para baixo: cores, cantos, fonte, ícones e
 * componentes. O botão do topo troca o tema da página inteira (claro e
 * escuro), e `?tema=escuro` abre direto no escuro. As cores são lidas do CSS na
 * hora, então o valor mostrado é o que a tela usa, nunca uma cópia que envelhece.
 * Página de quem constrói, fora do menu: o texto fica em português.
 */
import * as React from "react";

import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { Accordion } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Command } from "@/components/ui/command";
import { Drawer, DrawerClose, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import * as Icones from "@/lib/ui/icons";

type Tema = "light" | "dark";

const CORES: Array<{ grupo: string; tokens: string[] }> = [
  { grupo: "Fundo e superfície", tokens: ["bg", "surface", "surface-elevated", "overlay"] },
  { grupo: "Texto", tokens: ["text", "text-muted", "text-subtle"] },
  { grupo: "Borda", tokens: ["border", "border-strong"] },
  { grupo: "Cor da empresa", tokens: ["accent", "accent-soft", "accent-foreground"] },
  {
    grupo: "Estados",
    tokens: ["success", "success-bg", "success-fg", "warning", "warning-bg", "warning-fg", "error", "error-bg", "error-fg", "info", "info-bg", "info-fg"],
  },
  { grupo: "Inteligência artificial", tokens: ["ia", "ia-soft"] },
];

const CANTOS = ["sm", "md", "lg", "xl"];

const TAMANHOS: Array<{ classe: string; nome: string }> = [
  { classe: "text-xs", nome: "xs, 12 px" },
  { classe: "text-sm", nome: "sm, 14 px" },
  { classe: "text-base", nome: "base, 16 px" },
  { classe: "text-lg", nome: "lg, 18 px" },
  { classe: "text-xl", nome: "xl, 20 px" },
  { classe: "text-2xl", nome: "2xl, 24 px" },
  { classe: "text-3xl", nome: "3xl, 30 px" },
];

const semInscricao = () => () => undefined;

/** O tema da página: o escolhido no botão, senão o da URL (`?tema=escuro`), senão o claro. */
function useTema(): [Tema, (t: Tema) => void] {
  const pedido = React.useSyncExternalStore(
    semInscricao,
    () => new URLSearchParams(window.location.search).get("tema"),
    () => null,
  );
  const [escolhido, setEscolhido] = React.useState<Tema | null>(null);
  const tema: Tema = escolhido ?? (pedido === "escuro" ? "dark" : "light");
  React.useEffect(() => {
    document.documentElement.setAttribute("data-theme", tema);
  }, [tema]);
  return [tema, setEscolhido];
}

/** O valor do token no tema em vigor, relido quando o `data-theme` do `<html>` muda. */
function useValorDoToken(token: string): string {
  return React.useSyncExternalStore(
    (avisar) => {
      const vigia = new MutationObserver(avisar);
      vigia.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => vigia.disconnect();
    },
    () => getComputedStyle(document.documentElement).getPropertyValue(`--color-${token}`).trim(),
    () => "",
  );
}

function Secao({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-xl font-semibold text-text">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

function Cartao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-semibold text-text">{titulo}</h3>
      {children}
    </div>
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

const COMANDOS = [
  { id: "inicio", rotulo: "Ir para o Início", grupo: "Ir para", aoEscolher: () => undefined },
  { id: "conversas", rotulo: "Ir para Conversas", grupo: "Ir para", aoEscolher: () => undefined },
  { id: "ajustes", rotulo: "Abrir Configurações", grupo: "Ir para", palavras: "ajustes", aoEscolher: () => undefined },
  { id: "contato", rotulo: "Novo contato", grupo: "Criar", palavras: "cliente", aoEscolher: () => undefined },
  { id: "tarefa", rotulo: "Nova tarefa", grupo: "Criar", aoEscolher: () => undefined },
];

export default function VitrineDoDesign() {
  const [tema, setTema] = useTema();
  const [email, setEmail] = React.useState("contato@");
  const [plano, setPlano] = React.useState("mensal");
  const [dia, setDia] = React.useState<Date | null>(null);
  const tagDeIdioma = useTagDeIdioma();
  const erroDoEmail = /@.+\..+/.test(email) ? undefined : "Falta o domínio depois do @, como empresa.com.br.";

  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="sticky top-0 z-10 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div>
            <h1 className="text-lg font-semibold">Vitrine do design</h1>
            <p className="text-sm text-text-muted">Interface nova do Nautilus: tokens, fonte, ícones e componentes.</p>
          </div>
          <div role="group" aria-label="Tema" className="flex rounded-md border border-border bg-surface p-0.5">
            {(["light", "dark"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tema === t}
                onClick={() => setTema(t)}
                className="rounded-sm px-3 py-1.5 text-sm text-text-muted focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden aria-pressed:bg-accent aria-pressed:text-accent-foreground"
              >
                {t === "light" ? "Claro" : "Escuro"}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-8 sm:px-6">
        <Secao id="cores" titulo="Cores">
          <p className="max-w-2xl text-sm text-text-muted">
            Cada cor é um token. A tela usa o nome (bg-surface, text-text-muted), nunca o valor, e o tema escuro troca só o
            valor. A cor da empresa vem da marca de cada cliente.
          </p>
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

        <Secao id="cantos" titulo="Cantos">
          <div className="flex flex-wrap gap-4">
            {CANTOS.map((c) => (
              <div key={c} className="flex flex-col items-center gap-2">
                <span aria-hidden className="size-16 border border-border-strong bg-surface" style={{ borderRadius: `var(--radius-${c})` }} />
                <code className="text-xs text-text-muted">radius-{c}</code>
              </div>
            ))}
          </div>
        </Secao>

        <Secao id="fonte" titulo="Fonte">
          <Cartao titulo="Atkinson Hyperlegible Next">
            <p className="max-w-2xl text-sm text-text-muted">
              Feita para leitura fácil: letras que não se confundem (I, l, 1; O, 0) e números de mesma largura nas tabelas.
            </p>
            <div className="flex flex-col gap-2">
              {TAMANHOS.map((t) => (
                <div key={t.classe} className="flex flex-wrap items-baseline gap-x-4">
                  <code className="w-24 shrink-0 text-xs text-text-muted">{t.nome}</code>
                  <span className={t.classe}>Agenda de amanhã com 12 clientes</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-base">
              <span className="font-normal">Normal 400</span>
              <span className="font-medium">Média 500</span>
              <span className="font-semibold">Seminegrito 600</span>
              <span className="font-bold">Negrito 700</span>
              <span className="tabular-nums">R$ 1.234,50 às 09:30</span>
            </div>
          </Cartao>
        </Secao>

        <Secao id="icones" titulo="Ícones">
          <p className="max-w-2xl text-sm text-text-muted">
            Uma família só (Phosphor), sempre importada de lib/ui/icons. São {Object.keys(Icones).length} ícones.
          </p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {Object.entries(Icones)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([nome, Icone]) => {
                const Componente = Icone as React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
                return (
                  <li key={nome} className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-2 py-2">
                    <Componente aria-hidden className="size-5 shrink-0 text-text" />
                    <code className="truncate text-xs text-text-muted">{nome}</code>
                  </li>
                );
              })}
          </ul>
        </Secao>

        <Secao id="componentes" titulo="Componentes">
          <div className="grid gap-4 md:grid-cols-2">
            <Cartao titulo="Botões">
              <div className="flex flex-wrap gap-2">
                <Button>Salvar</Button>
                <Button variant="secondary">Duplicar</Button>
                <Button variant="outline">Cancelar</Button>
                <Button variant="ghost">Ver mais</Button>
                <Button variant="destructive">Excluir</Button>
                <Button variant="link">Abrir ajuda</Button>
              </div>
            </Cartao>

            <Cartao titulo="Campo com erro embaixo">
              <Field label="E-mail da empresa" hint="Usamos para avisos de cobrança." error={erroDoEmail} required>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Nome do negócio" hint="Aparece para a equipe e nos relatórios.">
                <Input defaultValue="Clínica Sorriso" />
              </Field>
            </Cartao>

            <Cartao titulo="Caixa de seleção e interruptor">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox defaultChecked /> Avisar a equipe por e-mail
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox indeterminate /> Todos os canais (parte marcada)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox disabled /> Opção desligada
              </label>
              <label className="flex items-center gap-2 text-sm">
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

            <Cartao titulo="Etiquetas">
              <div className="flex flex-wrap gap-2">
                <Badge>Novo</Badge>
                <Badge variant="neutral">Rascunho</Badge>
                <Badge variant="success">Pago</Badge>
                <Badge variant="warning">Esperando</Badge>
                <Badge variant="error">Atrasado</Badge>
                <Badge variant="info">Em andamento</Badge>
              </div>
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

            <Cartao titulo="Abas">
              <Tabs defaultValue="dados">
                <TabsList>
                  <TabsTrigger value="dados">Dados</TabsTrigger>
                  <TabsTrigger value="negocios">Negócios</TabsTrigger>
                  <TabsTrigger value="historico">Histórico</TabsTrigger>
                </TabsList>
                <TabsContent value="dados" className="text-sm text-text-muted">
                  Nome, telefone e e-mail do cliente.
                </TabsContent>
                <TabsContent value="negocios" className="text-sm text-text-muted">
                  Os negócios abertos com ele.
                </TabsContent>
                <TabsContent value="historico" className="text-sm text-text-muted">
                  Tudo o que aconteceu, em ordem.
                </TabsContent>
              </Tabs>
            </Cartao>

            <Cartao titulo="Gaveta">
              <p className="text-sm text-text-muted">Sobe de baixo no celular e entra pela direita no computador.</p>
              <Drawer>
                <DrawerTrigger asChild>
                  <Button variant="outline" className="self-start">
                    Abrir filtros
                  </Button>
                </DrawerTrigger>
                <DrawerContent
                  titulo="Filtrar conversas"
                  descricao="Escolha o que aparece na lista."
                  rodape={
                    <DrawerClose asChild>
                      <Button>Aplicar filtros</Button>
                    </DrawerClose>
                  }
                >
                  <div className="flex flex-col gap-3 py-2">
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox defaultChecked /> Só as minhas
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox /> Esperando resposta
                    </label>
                  </div>
                </DrawerContent>
              </Drawer>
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
