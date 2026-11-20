"use client";

/**
 * O painel de provedores de IA.
 *
 * ## A decisão de desenho que manda em tudo aqui
 *
 * São 23 pontos configuráveis. Mostrar 23 seletores de uma vez transformaria a
 * tela num painel de avião para alguém que não é engenheiro — e o resultado
 * previsível seria ninguém tocar em nada, o que devolve o problema original.
 *
 * Então a tela abre agrupada por PAPEL ("Atender o cliente", "Entender a
 * conversa"…), mostrando o que cada grupo usa hoje. Quem quiser precisão
 * abre "Configuração avançada" e escolhe ponto a ponto. O agrupamento é só de
 * exibição: o que se grava é sempre por ponto, porque o roteiro do produto
 * prevê modelo local, e modelo local pequeno só é confiável como especialista
 * de uma tarefa só.
 *
 * ## Por que cada cartão mostra "o que acontece se falhar"
 *
 * A pergunta que trouxe esta tela à existência não foi "qual modelo está aqui",
 * foi "por que isso falhou e eu não vi". Um painel que só lista provedor e
 * modelo responde a primeira e deixa a segunda de pé. Por isso cada ponto
 * carrega o sintoma em português de gente — é o que liga uma linha de
 * configuração a algo que a pessoa já viu acontecer no negócio dela.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { useT } from "@/hooks/i18n/useT";
import { Plus } from "@/lib/ui/icons";

import { AddCredentialDialog } from "../../credentials/_components/AddCredentialDialog";
import { FileiraDeChavesEModelos } from "../../credentials/_moldura";
import { CartaoDeMapas } from "./CartaoDeMapas";
import { CartaoDoJev, jevNoPonto, useDadosDoJev, type DadosDoJev } from "./CartaoDoJev";

interface Ponto {
  id: string;
  rotulo: string;
  oQueFaz: string;
  papel: string;
  exige: { tools?: boolean; imagem?: boolean; audio?: boolean; embeddingDims?: number };
  sintomaDeFalha: string;
  fixo: { razao: string } | null;
  mandadoPeloAgente: boolean;
  efetivo: {
    provider: string;
    modelId: string | null;
    credentialId: string | null;
    baseUrl: string | null;
    origem: string;
    porQue: string;
  };
  avisos: string[];
}

interface Modelo {
  provider: string;
  model_id: string;
  display_name: string;
  supports_tools: boolean;
  supports_vision: boolean;
  input_price_per_million_cents: number | null;
}

interface Credencial {
  id: string;
  provider: string;
  label: string;
  api_key_last4: string | null;
}

interface Provedor {
  id: string;
  rotulo: string;
  quandoUsar: string;
  ondePegarAChave: string;
  /** Aceita apontar para outro endpoint (é compatível com a API da OpenAI). */
  aceitaEndpointProprio: boolean;
}

interface Dados {
  papeis: Record<string, { rotulo: string; explicacao: string }>;
  pontos: Ponto[];
  provedores: Provedor[];
  credenciais: Credencial[];
  /** Há chave de IA no `.env` da instalação (`lerAmbiente`). */
  instalacaoTemChave: boolean;
  modelos: Modelo[];
  padrao: { provider: string; defaultModel: string | null };
  podeEditar: boolean;
}

export function PainelDeProvedores() {
  const t = useT();
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [avancado, setAvancado] = useState<Record<string, boolean>>({});
  const [adicionando, setAdicionando] = useState(false);
  const jev = useDadosDoJev();

  const carregar = useCallback(async () => {
    // O try/catch não é zelo genérico: sem ele, qualquer exceção (rede caindo,
    // resposta que não é JSON, erro 500 com corpo HTML) deixava a tela presa em
    // "Carregando…" PARA SEMPRE, sem nada explicando. Medido na primeira
    // execução do e2e desta tela — que é a mesma falha muda que este painel
    // veio acabar, recriada dentro dele.
    try {
      const res = await fetch("/api/v1/ai/providers");
      const texto = await res.text();
      type Resposta = { data?: unknown; error?: { message?: string } };
      let json: Resposta | null = null;
      try {
        json = JSON.parse(texto) as Resposta;
      } catch {
        // Corpo não-JSON quer dizer que a resposta nem chegou ao handler
        // (proxy, erro de runtime). O começo do corpo é o que há de mais
        // informativo, então ele vai para a tela em vez de sumir no console.
        setErro(`${t("resposta inesperada do servidor")} (${res.status}): ${texto.slice(0, 200)}`);
        return;
      }
      if (!res.ok) {
        setErro(
          json?.error?.message
            ? t(json.error.message)
            : `${t("não consegui carregar a configuração")} (${res.status})`,
        );
        return;
      }
      setErro(null);
      setDados(json?.data as Dados);
    } catch {
      // A mensagem do navegador ("Failed to fetch") é inglês e não diz nada.
      setErro(t("não consegui falar com o servidor"));
    }
  }, [t]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const porPapel = useMemo(() => {
    if (!dados) return [];
    const grupos = new Map<string, Ponto[]>();
    for (const p of dados.pontos) {
      grupos.set(p.papel, [...(grupos.get(p.papel) ?? []), p]);
    }
    return [...grupos.entries()].map(([papel, pontos]) => ({
      papel,
      info: dados.papeis[papel] ?? { rotulo: papel, explicacao: "" },
      pontos,
    }));
  }, [dados]);

  if (erro) {
    return (
      <Moldura>
        <Card className="p-5">
          <h2 className="ds-titulo-de-cartao">{t("Não consegui carregar a configuração de IA")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{erro}</p>
          <Button className="mt-4" variant="outline" onClick={() => void carregar()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      </Moldura>
    );
  }

  if (!dados) {
    return (
      <Moldura>
        <Esqueleto />
      </Moldura>
    );
  }

  const semChave = dados.credenciais.length === 0;
  // Com a chave da instalação atendendo, faltar a da empresa é aviso e vem
  // depois do "Modelo padrão"; sem chave nenhuma, é o que trava tudo e fica no topo.
  const avisoSemChave = (
    <Card className="bg-warning-bg p-4 text-warning-fg shadow-none" data-testid="aviso-sem-chave">
      <p className="text-sm">
        {t("Você ainda não cadastrou a chave da sua IA principal, a que conversa com os clientes.")}{" "}
        {/* Só é verdade quando a instalação tem chave; sem ela, a frase
            contradizia o cartão do Jev logo abaixo. */}
        {dados.instalacaoTemChave &&
          t("Enquanto isso, o atendimento usa a chave que veio na instalação.")}{" "}
        <Link className="underline underline-offset-4" href="/app/ai/credentials">
          {t("Cadastrar uma chave")}
        </Link>
      </p>
    </Card>
  );

  return (
    <Moldura testid="painel-de-provedores">
      {/* O título da tela ("IA") é da casca. Aqui fica o nome da região, para
          leitor de tela. */}
      <h2 className="sr-only">{t("Provedores de IA")}</h2>
      {/* Sem frase de abertura: a tela começa no "Modelo padrão", que já diz
          em quantos pontos ele vale (desenho). */}

      {/* O botão principal mora no cabeçalho da casca, como em Chaves: abre o
          mesmo formulário, e a tela se relê depois de salvar. Só para quem a
          rota deixa cadastrar chave (quem administra a empresa). */}
      {dados.podeEditar && (
        <>
          <NoCabecalho>
            <Button
              onClick={() => setAdicionando(true)}
              aria-label={t("Adicionar chave")}
              className="max-md:w-11 max-md:px-0"
            >
              <Plus weight="bold" aria-hidden />
              <span className="max-md:hidden">{t("Adicionar chave")}</span>
            </Button>
          </NoCabecalho>
          <AddCredentialDialog
            open={adicionando}
            onOpenChange={setAdicionando}
            aoSalvar={() => {
              void carregar();
              void jev.recarregar();
            }}
          />
        </>
      )}

      {semChave && !dados.instalacaoTemChave ? avisoSemChave : null}
      <CartaoDoPadrao dados={dados} aoSalvar={carregar} />
      {semChave && dados.instalacaoTemChave ? avisoSemChave : null}

      {/* O cartão do Jev vem de outra rota e chega depois: enquanto ele não
          chega, o lugar dele fica guardado para a tela não pular. */}
      {!jev.dados && !jev.erro ? (
        <Card aria-busy className="min-h-44 space-y-3 p-5">
          <span className="ds-esqueleto block h-5 w-48 rounded-full" />
          <span className="ds-esqueleto block h-3.5 w-full max-w-xl rounded-full" />
          <span className="ds-esqueleto block h-3.5 w-2/3 max-w-md rounded-full" />
        </Card>
      ) : (
        <CartaoDoJev dados={jev.dados} erro={jev.erro} recarregar={jev.recarregar} />
      )}

      {porPapel.map(({ papel, info, pontos }) => (
        <Card key={papel} className="p-5" data-testid={`papel-${papel}`}>
          <section>
            <h2 className="ds-titulo-de-cartao">{t(info.rotulo)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(info.explicacao)}</p>

            <ResumoDoGrupo pontos={pontos} />

            <div className="mt-3">
              <Button
                variant="secondary"
                size="sm"
                data-testid={`avancado-${papel}`}
                aria-expanded={avancado[papel] === true}
                onClick={() => setAvancado((a) => ({ ...a, [papel]: !a[papel] }))}
              >
                {avancado[papel] ? t("Ocultar") : t("Configuração avançada")} ({pontos.length}{" "}
                {pontos.length === 1 ? t("ponto") : t("pontos")})
              </Button>
            </div>

            {avancado[papel] && (
              <div className="mt-4 divide-y divide-border border-t border-border">
                {pontos.map((ponto) => (
                  <CartaoDoPonto
                    key={ponto.id}
                    ponto={ponto}
                    dados={dados}
                    jev={jev.dados}
                    aoSalvar={carregar}
                  />
                ))}
              </div>
            )}
          </section>
        </Card>
      ))}

      <CartaoDeMapas />
    </Moldura>
  );
}

/**
 * A moldura que os três estados repetem (carregando, erro e com dados): a
 * largura, o espaço entre os cartões e a fileira de links entre Chaves e
 * Modelos. O respiro em volta é da casca.
 */
function Moldura({ testid, children }: { testid?: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4" data-testid={testid}>
      <FileiraDeChavesEModelos atual="modelos" />
      {children}
    </div>
  );
}

/**
 * O esqueleto ocupa a altura do que vai chegar: a frase, o cartão do modelo
 * padrão, o do Jev e os grupos de pontos.
 */
function Esqueleto() {
  const t = useT();
  return (
    <div aria-busy className="flex flex-col gap-4" data-testid="painel-carregando">
      <span className="sr-only">{t("Carregando…")}</span>
      <span className="ds-esqueleto block h-5 w-full max-w-2xl rounded-full" />
      <Card className="min-h-52 space-y-4 p-5">
        <span className="ds-esqueleto block h-5 w-40 rounded-full" />
        <span className="ds-esqueleto block h-3.5 w-full max-w-xl rounded-full" />
        <div className="grid gap-3 sm:grid-cols-2">
          <span className="ds-esqueleto block h-11 rounded-lg lg:h-9" />
          <span className="ds-esqueleto block h-11 rounded-lg lg:h-9" />
        </div>
      </Card>
      {Array.from({ length: 4 }, (_, i) => (
        <Card key={i} className="min-h-44 space-y-3 p-5">
          <span className="ds-esqueleto block h-5 w-48 rounded-full" />
          <span className="ds-esqueleto block h-3.5 w-full max-w-xl rounded-full" />
          <span className="ds-esqueleto block h-6 w-56 rounded-full" />
          <span className="ds-esqueleto block h-11 w-52 rounded-full lg:h-8" />
        </Card>
      ))}
    </div>
  );
}

/** O que o grupo usa hoje, sem obrigar a abrir ponto a ponto. */
function CartaoDoPadrao({ dados, aoSalvar }: { dados: Dados; aoSalvar: () => Promise<void> }) {
  const t = useT();
  const [provider, setProvider] = useState(dados.padrao.provider);
  const [modelId, setModelId] = useState(dados.padrao.defaultModel ?? "");
  const [salvando, setSalvando] = useState(false);

  const modelosDoProvedor = useMemo(
    () => dados.modelos.filter((m) => m.provider === provider),
    [dados.modelos, provider],
  );

  // Quantos pontos herdam HOJE. É o número que explica por que esta caixa
  // importa: numa instalação nova são 24 de 25, e trocar aqui muda os 24.
  const herdam = dados.pontos.filter((p) => p.efetivo.origem === "padrao_da_organizacao");

  // Os que o padrão NÃO resolve sozinho: embedding precisa de modelo de
  // embedding (com a dimensão certa) e áudio precisa de transcritor. Dizer
  // isto aqui é mais barato que deixar a busca degradar em silêncio depois —
  // que é o modo de falha que `avisosDeLeitura` no resolver já descreve.
  const especialistas = dados.pontos.filter(
    (p) => p.exige.embeddingDims !== undefined || p.exige.audio === true,
  );

  const mudou = provider !== dados.padrao.provider || modelId !== (dados.padrao.defaultModel ?? "");

  async function salvar() {
    setSalvando(true);
    try {
      const res = await fetch("/api/v1/ai/providers", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, default_model: modelId }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message ? t(json.error.message) : t("não consegui salvar"));
        return;
      }
      // Sem catálogo sincronizado a rota grava, mas avisa que não deu para
      // conferir o identificador. Engolir o aviso trocaria um "não salvou" por um
      // "salvou" que só falha depois, em todo ponto herdado pelo padrão.
      const avisos: string[] = json?.data?.avisos ?? [];
      if (avisos.length > 0) avisos.forEach((a) => toast.warning(t(a)));
      else toast.success(`${t("O padrão agora é")} ${modelId}`);
      await aoSalvar();
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Card className="p-5" data-testid="cartao-do-padrao">
      <h2 className="ds-titulo-de-cartao">{t("Modelo padrão")}</h2>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <Label className="text-[13px]">{t("Provedor")}</Label>
          <Select
            value={provider}
            onValueChange={(v) => {
              setProvider(v);
              // Modelo de outro provedor não vale nada aqui: com catálogo
              // sincronizado a rota confere o par (provider, model_id) e
              // devolveria 404.
              setModelId("");
            }}
          >
            <SelectTrigger data-testid="padrao-provider" aria-label={t("Provedor")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {dados.provedores.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {t(p.rotulo)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0">
          <Label className="text-xs">{t("Modelo")}</Label>
          {/*
            AQUI VALE A MESMA REGRA DO `CartaoDoPonto`, e pelo mesmo motivo: o
            `baseline.sql` semeia `ai_models` só para anthropic/openai/google, e
            os modelos da OpenRouter só chegam quando a sincronização do catálogo
            roda. Numa instalação recém-feita — ou sem scheduler — o combo abria
            com zero opções e o "Salvar padrão" ficava desabilitado, sem nenhum
            caminho para gravar o modelo. Com o catálogo vazio o campo vira texto
            livre, e a rota grava avisando que não deu para conferir o
            identificador.
          */}
          {modelosDoProvedor.length === 0 ? (
            <>
              <Input
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="ex.: meta-llama/llama-3.3-70b-instruct"
                data-testid="padrao-modelo"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {t(
                  "O catálogo deste provedor ainda não foi baixado. Digite o identificador do modelo como o provedor o nomeia — a lista completa aparece sozinha depois da primeira sincronização.",
                )}
              </p>
            </>
          ) : (
            <Select value={modelId} onValueChange={setModelId}>
              <SelectTrigger data-testid="padrao-modelo" aria-label={t("Modelo")}>
                <SelectValue placeholder={t("escolha")} />
              </SelectTrigger>
              <SelectContent>
                {modelosDoProvedor.map((m) => (
                  <SelectItem key={m.model_id} value={m.model_id}>
                    {m.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {/* A frase que diz o alcance e o botão, na mesma linha no computador;
          no celular o botão desce e ocupa a largura. */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {t("Vale em {n} dos {total} pontos. Trocar aqui muda todos de uma vez.")
            .replace("{n}", String(herdam.length))
            .replace("{total}", String(dados.pontos.length))}
        </p>
        {dados.podeEditar && (
          <Button
            className="shrink-0"
            disabled={salvando || !mudou || modelId === ""}
            onClick={() => void salvar()}
            data-testid="salvar-padrao"
          >
            {salvando ? t("Salvando…") : t("Salvar padrão")}
          </Button>
        )}
      </div>

      {especialistas.length > 0 && (
        <p
          className="mt-3 max-w-2xl text-xs text-muted-foreground"
          data-testid="padrao-especialistas"
        >
          {especialistas.length}{" "}
          {t(
            "pontos precisam de um modelo especialista (embedding ou áudio) e não seguem este padrão — configure cada um abaixo:",
          )}{" "}
          {especialistas.map((p) => t(p.rotulo)).join(", ")}.
        </p>
      )}
    </Card>
  );
}

function ResumoDoGrupo({ pontos }: { pontos: Ponto[] }) {
  const t = useT();
  const modelos = [...new Set(pontos.map((p) => p.efetivo.modelId ?? t("não definido")))];
  const comAviso = pontos.filter((p) => p.avisos.length > 0).length;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{t("Usando:")}</span>
        {modelos.map((m) => (
          <Badge key={m} variant="neutral" className="font-mono whitespace-nowrap">
            {m}
          </Badge>
        ))}
      </div>
      {comAviso > 0 && (
        <p className="mt-2 text-sm text-warning-fg" data-testid="grupo-com-aviso">
          {comAviso === 1
            ? t("1 ponto deste grupo precisa da sua atenção.")
            : `${comAviso} ${t("pontos deste grupo precisam da sua atenção.")}`}
        </p>
      )}
    </div>
  );
}

function CartaoDoPonto({
  ponto,
  dados,
  jev,
  aoSalvar,
}: {
  ponto: Ponto;
  dados: Dados;
  jev: DadosDoJev | null;
  aoSalvar: () => Promise<void>;
}) {
  const t = useT();
  const oJevAqui = jevNoPonto(jev, ponto.id);
  const [provider, setProvider] = useState(ponto.efetivo.provider);
  const [modelId, setModelId] = useState(ponto.efetivo.modelId ?? "");
  const [credentialId, setCredentialId] = useState(ponto.efetivo.credentialId ?? "");
  const [baseUrl, setBaseUrl] = useState(ponto.efetivo.baseUrl ?? "");
  const [salvando, setSalvando] = useState(false);

  const modelosDoProvider = dados.modelos.filter((m) => m.provider === provider);
  const credsDoProvider = dados.credenciais.filter((c) => c.provider === provider);
  // Endpoint próprio só faz sentido em provedor compatível com a API da OpenAI
  // — é a mesma condição que `lib/ai/pontos/provedores.ts` declara e que o
  // registry aplica junto da allowlist do egress.
  const aceitaEndpointProprio =
    dados.provedores.find((p) => p.id === provider)?.aceitaEndpointProprio === true;

  const editavel = dados.podeEditar && ponto.fixo === null && !ponto.mandadoPeloAgente;

  async function salvar() {
    setSalvando(true);
    try {
      const res = await fetch("/api/v1/ai/providers", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          purpose: ponto.id,
          provider,
          model_id: modelId,
          credential_id: credentialId || null,
          // A coluna existia, o PUT a aceitava e o registry a honrava — e nada
          // na tela a enviava. Quem quisesse apontar para um gateway próprio (o
          // caso declarado como motivação da coluna, e o degrau para modelo
          // local) só conseguia pela API. Configuração sem superfície é
          // capacidade que ninguém alcança.
          base_url: aceitaEndpointProprio && baseUrl.trim() !== "" ? baseUrl.trim() : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        // A mensagem do servidor é escrita para leigo (ver validar-binding.ts).
        // `t()` repassa direto quando não há entrada no dicionário — não é
        // traduzir de novo, é a mesma degradação graciosa do resto do app.
        toast.error(json?.error?.message ? t(json.error.message) : t("não consegui salvar"));
        return;
      }
      const avisos: string[] = json?.data?.avisos ?? [];
      if (avisos.length > 0) avisos.forEach((a) => toast.warning(t(a)));
      else toast.success(`"${t(ponto.rotulo)}" ${t("agora usa")} ${modelId}`);
      await aoSalvar();
    } finally {
      setSalvando(false);
    }
  }

  return (
    // Uma linha do grupo, separada das outras por um fio: o cartão é o do grupo.
    <div className="py-4 last:pb-0" data-testid={`ponto-${ponto.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold lg:text-sm">{t(ponto.rotulo)}</h3>
            {ponto.exige.tools && (
              <Badge variant="info" className="whitespace-nowrap">
                {t("precisa de ferramentas")}
              </Badge>
            )}
            {ponto.fixo && (
              <Badge variant="neutral" className="whitespace-nowrap">
                {t("fixo")}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{t(ponto.oQueFaz)}</p>
          {/* O modelo deste cartão continua valendo com o Jev ligado — como
              reserva, ou como quem decide enquanto o Jev só observa. */}
          {oJevAqui && (
            <p className="mt-1 text-xs text-accent" data-testid={`jev-no-ponto-${ponto.id}`}>
              {oJevAqui === "observacao"
                ? t("O Jev observa; o modelo abaixo ainda decide.")
                : oJevAqui === "sozinho"
                  ? t("O Jev mede sozinho: não há modelo de reserva.")
                  : t(oJevAqui.decide)}
            </p>
          )}
        </div>
        <div className="text-xs text-muted-foreground sm:text-right">
          <div className="font-mono break-all">{ponto.efetivo.modelId ?? "—"}</div>
          <div data-testid={`origem-${ponto.id}`}>{t(ponto.efetivo.porQue)}</div>
        </div>
      </div>

      {/* O que a pessoa VÊ quando este ponto falha. É a razão de a tela existir. */}
      <p className="mt-3 rounded-lg bg-surface-elevated p-3 text-[13px] text-muted-foreground">
        <span className="font-medium">{t("Se falhar:")}</span> {t(ponto.sintomaDeFalha)}
      </p>

      {ponto.avisos.map((a) => (
        <p
          key={a}
          className="mt-2 rounded-lg bg-warning-bg p-3 text-[13px] text-warning-fg"
          data-testid={`aviso-${ponto.id}`}
        >
          {t(a)}
        </p>
      ))}

      {ponto.fixo && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid={`razao-fixo-${ponto.id}`}>
          {t(ponto.fixo.razao)}
        </p>
      )}

      {ponto.mandadoPeloAgente && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t("Este ponto usa o modelo definido na versão publicada do agente.")}{" "}
          <Link className="underline underline-offset-4" href="/app/ai/agents">
            {t("Configurar no agente")}
          </Link>
        </p>
      )}

      {editavel && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <Label className="text-xs">{t("Provedor")}</Label>
            <Select
              value={provider}
              onValueChange={(v) => {
                setProvider(v);
                setModelId("");
                setCredentialId("");
              }}
            >
              <SelectTrigger data-testid={`provider-${ponto.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dados.provedores.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs">{t("Modelo")}</Label>
            {/*
              Catálogo vazio não pode ser beco sem saída. O `baseline.sql` semeia
              `ai_models` só para anthropic/openai/google; os da OpenRouter só
              chegam quando o cron diário roda. Numa VPS recém-instalada, quem
              escolhia OpenRouter via um combo com zero opções e o Salvar
              desabilitado — travado até as 04h15 do dia seguinte, e para sempre
              num deploy sem scheduler. Aqui o campo vira texto livre: a API já
              aceita modelo fora do catálogo e devolve o aviso de que não
              conhece (`validar-binding.ts`, `conhecido: false`).
            */}
            {modelosDoProvider.length === 0 ? (
              <>
                <Input
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  placeholder="ex.: meta-llama/llama-3.3-70b-instruct"
                  data-testid={`modelo-${ponto.id}`}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(
                    "O catálogo deste provedor ainda não foi baixado. Digite o identificador do modelo como o provedor o nomeia — a lista completa aparece sozinha depois da primeira sincronização.",
                  )}
                </p>
              </>
            ) : (
              <Select value={modelId} onValueChange={setModelId}>
                <SelectTrigger data-testid={`modelo-${ponto.id}`}>
                  <SelectValue placeholder={t("escolha")} />
                </SelectTrigger>
                <SelectContent>
                  {modelosDoProvider.map((m) => (
                    <SelectItem key={m.model_id} value={m.model_id}>
                      {m.display_name}
                      {ponto.exige.tools && !m.supports_tools ? ` — ${t("sem ferramentas")}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div>
            <Label className="text-xs">{t("Chave")}</Label>
            <Select value={credentialId} onValueChange={setCredentialId}>
              <SelectTrigger data-testid={`chave-${ponto.id}`}>
                <SelectValue placeholder={t("da instalação")} />
              </SelectTrigger>
              <SelectContent>
                {credsDoProvider.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label} ••{c.api_key_last4 ?? "??"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {aceitaEndpointProprio && (
            <div className="sm:col-span-3">
              <Label className="text-xs">{t("Endereço próprio (opcional)")}</Label>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://mi-gateway.ejemplo.com/v1"
                data-testid={`base-url-${ponto.id}`}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {t(
                  "Deixe em branco para usar o endereço oficial do provedor. Use isto para apontar para um gateway compatível com a API da OpenAI. Um endereço na rede do servidor só funciona se quem administra a instalação o tiver liberado em Administração › Destinos internos — e, mesmo liberado, ele não vale para o endereço que esta empresa escolhe aqui.",
                )}
              </p>
            </div>
          )}

          <div className="sm:col-span-3">
            <Button
              size="sm"
              disabled={salvando || !modelId}
              onClick={() => void salvar()}
              data-testid={`salvar-${ponto.id}`}
            >
              {salvando ? t("Salvando…") : t("Salvar")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
