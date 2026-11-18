"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Buildings, CaretRight, MagnifyingGlass, Plus, UploadSimple } from "@/lib/ui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

import {
  BuscaDoCadastro,
  EsqueletoDeLinhas,
  IniciaisDaEmpresa,
  MolduraDoCadastro,
} from "./_moldura";
import { EsqueletoDoPainel, PainelDaEmpresa, SeloDaSituacao } from "./_painel";

interface CompanyRow {
  id: string;
  trade_name: string | null;
  legal_name: string | null;
  cnpj: string | null;
  city: string | null;
  state: string | null;
  registration_status: string | null;
  enrichment_status: string;
  updated_at: string;
}

/**
 * A tela é larga o bastante para o detalhe ao lado da lista? No computador o
 * clique na linha abre o detalhe ali mesmo; no celular a linha leva à ficha.
 */
const TELA_LARGA = "(min-width: 1024px)";
function inscreverNaLargura(avisar: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const consulta = window.matchMedia(TELA_LARGA);
  consulta.addEventListener("change", avisar);
  return () => consulta.removeEventListener("change", avisar);
}
const lerLargura = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia(TELA_LARGA).matches;
const semLargura = (): boolean => false;

export function CompaniesListClient() {
  const t = useT();
  const telaLarga = useSyncExternalStore(inscreverNaLargura, lerLargura, semLargura);
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [falhaAoCarregar, setFalhaAoCarregar] = useState(false);
  /** A empresa aberta no detalhe ao lado. Sem escolha, vale a primeira da lista. */
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [legalName, setLegalName] = useState("");
  const [tradeName, setTradeName] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [district, setDistrict] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [consulting, setConsulting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Aviso que NÃO é erro: consulta ok, mas algo o usuário precisa ver. */
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = search ? `?search=${encodeURIComponent(search)}` : "";
    try {
      const res = await fetch(`/api/v1/companies${qs}`);
      const json = await res.json();
      setRows(Array.isArray(json.data) ? json.data : []);
      setFalhaAoCarregar(!res.ok);
    } catch {
      setRows([]);
      setFalhaAoCarregar(true);
    }
    setLoading(false);
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Consulta ANTES de criar (#1937): o CNPJ vai pra BrasilAPI, os dados públicos
   * preenchem o formulário e quem cria revisa. Nada é gravado aqui — a rota de
   * lookup só lê.
   */
  async function consultar() {
    setConsulting(true);
    setError(null);
    setAviso(null);
    const res = await fetch(`/api/v1/companies/lookup?cnpj=${encodeURIComponent(cnpj)}`);
    const json = await res.json().catch(() => null);
    setConsulting(false);
    if (!res.ok) {
      const dica = json?.error?.details?.dica;
      setError(
        [json?.error?.message ?? t("Não foi possível consultar o CNPJ."), dica]
          .filter(Boolean)
          .join(" "),
      );
      return;
    }
    const dados = json?.data ?? {};
    const f = dados.fields ?? {};
    setLegalName((f.legal_name as string) || legalName);
    setTradeName((f.trade_name as string) || tradeName);
    setStreet((f.street as string) || "");
    setNumber((f.number as string) || "");
    setComplement((f.complement as string) || "");
    setDistrict((f.district as string) || "");
    setCity((f.city as string) || "");
    setState((f.state as string) || "");
    setZipCode((f.zip_code as string) || "");
    setEmail((f.email as string) || "");
    setPhone((f.phone as string) || "");
    if (dados.cnpj) setCnpj(dados.cnpj);
    setAviso(
      dados.already_registered
        ? t("Já existe uma empresa com este CNPJ nesta organização. Revise antes de criar.")
        : t("Dados públicos preenchidos. Revise antes de criar."),
    );
  }

  async function create() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/v1/companies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        legal_name: legalName || null,
        trade_name: tradeName || null,
        cnpj: cnpj || null,
        street: street || null,
        number: number || null,
        complement: complement || null,
        district: district || null,
        city: city || null,
        state: state || null,
        zip_code: zipCode || null,
        email: email || null,
        phone: phone || null,
        enrich: true,
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(json.error?.message ?? t("Não foi possível criar."));
      return;
    }
    setCreateOpen(false);
    setLegalName("");
    setTradeName("");
    setCnpj("");
    setStreet("");
    setNumber("");
    setComplement("");
    setDistrict("");
    setCity("");
    setState("");
    setZipCode("");
    setEmail("");
    setPhone("");
    setAviso(null);
    void load();
  }

  const abrirNova = () => setCreateOpen(true);
  const aberta = rows.find((c) => c.id === escolhida)?.id ?? rows[0]?.id ?? null;
  // Há detalhe a mostrar (ou a caminho): lista com linhas, ou ainda carregando a primeira vez.
  const temDetalhe = rows.length > 0 || (loading && !falhaAoCarregar);

  return (
    <MolduraDoCadastro
      atual="empresas"
      busca={
        <BuscaDoCadastro
          valor={searchInput}
          aoMudar={setSearchInput}
          rotulo={t("Buscar por nome ou CNPJ")}
        />
      }
    >
      <h2 className="sr-only">{t("Empresas")}</h2>
      {/* No cabeçalho da casca: a porta das importações e o botão principal. */}
      <NoCabecalho>
        <Button asChild variant="outline" className="max-md:w-11 max-md:px-0">
          <Link href="/app/imports" aria-label={t("Importar")}>
            <UploadSimple /> <span className="max-md:sr-only">{t("Importar")}</span>
          </Link>
        </Button>
        <Button
          type="button"
          onClick={abrirNova}
          aria-label={t("Nova empresa")}
          className="max-md:w-11 max-md:px-0"
        >
          <Plus weight="bold" /> <span className="max-md:sr-only">{t("Nova empresa")}</span>
        </Button>
      </NoCabecalho>

      <div
        className={cn(
          "grid items-start gap-4",
          temDetalhe && "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]",
        )}
      >
        <section aria-label={t("Lista de empresas")} className="min-w-0">
          {loading && rows.length === 0 ? (
            <EsqueletoDeLinhas />
          ) : falhaAoCarregar ? (
            <Card className="flex flex-col items-start gap-3 p-5" role="alert">
              <p className="text-sm">{t("Não foi possível carregar as empresas.")}</p>
              <Button type="button" variant="outline" onClick={() => void load()}>
                {t("Tentar de novo")}
              </Button>
            </Card>
          ) : rows.length === 0 ? (
            <Card className="px-6">
              {search ? (
                <EmptyState
                  icon={MagnifyingGlass}
                  headline={t("Nenhuma empresa encontrada.")}
                  subcopy={t("Tente outro nome ou outro CNPJ.")}
                />
              ) : (
                <EmptyState
                  icon={Buildings}
                  headline={t("Nenhuma empresa ainda.")}
                  subcopy={t("Cadastre a primeira empresa ou importe uma planilha.")}
                  primary={{ label: t("Nova empresa"), onClick: abrirNova }}
                  secondary={{ label: t("Importar"), href: "/app/imports" }}
                />
              )}
            </Card>
          ) : (
            <ul
              data-testid="lista-de-empresas"
              className="flex flex-col gap-2 lg:gap-1 lg:rounded-xl lg:bg-surface lg:p-2 lg:shadow-sm"
            >
              {rows.map((c) => {
                const nome = c.trade_name || c.legal_name || "—";
                const local = [c.city, c.state].filter(Boolean).join("/");
                const naVitrine = telaLarga && aberta === c.id;
                return (
                  <li key={c.id}>
                    <Link
                      href={`/app/companies/${c.id}`}
                      aria-current={naVitrine ? "true" : undefined}
                      onClick={(e) => {
                        // No computador a linha abre o detalhe ao lado; com tecla de
                        // atalho (nova aba) e no celular o link segue para a ficha.
                        if (!telaLarga || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        e.preventDefault();
                        setEscolhida(c.id);
                      }}
                      className={cn(
                        "flex min-h-[76px] items-center gap-3 rounded-xl px-4 py-3 shadow-sm lg:shadow-none",
                        "transition-[background-color,scale] duration-fast ease-out active:scale-[0.99]",
                        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                        naVitrine ? "bg-accent-soft" : "bg-surface hover:bg-surface-elevated",
                      )}
                    >
                      <IniciaisDaEmpresa nome={nome} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold tracking-tight">
                          {nome}
                        </span>
                        <span className="block truncate text-sm tabular-nums text-muted-foreground">
                          {c.cnpj || t("Sem CNPJ")}
                        </span>
                        {local ? (
                          <span className="block truncate text-sm text-muted-foreground">{local}</span>
                        ) : null}
                      </span>
                      <SeloDaSituacao
                        cadastral={c.registration_status}
                        enriquecimento={c.enrichment_status}
                      />
                      <CaretRight aria-hidden className="size-4 shrink-0 text-muted-foreground lg:hidden" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* O detalhe só existe no computador: no celular a linha leva à ficha.
            O lugar dele fica reservado desde o carregamento, para a lista não pular. */}
        {temDetalhe ? (
          <aside
            aria-label={t("Empresa escolhida")}
            className="hidden min-w-0 lg:sticky lg:top-4 lg:block"
          >
            {telaLarga && aberta ? <PainelDaEmpresa id={aberta} /> : <EsqueletoDoPainel />}
          </aside>
        ) : null}
      </div>

      <Dialog
        open={createOpen}
        onOpenChange={(aberto) => {
          setCreateOpen(aberto);
          if (aberto) {
            setError(null);
            setAviso(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Nova empresa")}</DialogTitle>
          </DialogHeader>
          <div className="grid max-h-[60vh] gap-3 overflow-y-auto py-2 pr-1">
            <div className="grid gap-1.5">
              <Label>{t("Razão social")}</Label>
              <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>{t("Nome fantasia")}</Label>
              <Input value={tradeName} onChange={(e) => setTradeName(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>CNPJ</Label>
              <div className="flex gap-2">
                <Input
                  value={cnpj}
                  onChange={(e) => setCnpj(e.target.value)}
                  placeholder="00.000.000/0000-00"
                  maxLength={32}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void consultar()}
                  disabled={consulting || !cnpj.trim()}
                >
                  {consulting ? t("Consultando…") : t("Consultar CNPJ")}
                </Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>{t("E-mail")}</Label>
                <Input
                  type="email"
                  value={email}
                  maxLength={254}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{t("Telefone")}</Label>
                <Input value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
              <div className="grid gap-1.5">
                <Label>{t("Rua")}</Label>
                <Input
                  value={street}
                  maxLength={300}
                  onChange={(e) => setStreet(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{t("Número")}</Label>
                <Input value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>{t("Complemento")}</Label>
                <Input
                  value={complement}
                  maxLength={120}
                  onChange={(e) => setComplement(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{t("Bairro")}</Label>
                <Input
                  value={district}
                  maxLength={120}
                  onChange={(e) => setDistrict(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_5rem_9rem]">
              <div className="grid gap-1.5">
                <Label>{t("Cidade")}</Label>
                <Input value={city} maxLength={120} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label>UF</Label>
                <Input
                  value={state}
                  maxLength={2}
                  onChange={(e) => setState(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>CEP</Label>
                <Input
                  value={zipCode}
                  maxLength={16}
                  onChange={(e) => setZipCode(e.target.value)}
                />
              </div>
            </div>
            {aviso ? (
              <p
                role="status"
                className="rounded-xl bg-warning-bg p-3 text-sm text-warning-fg"
              >
                {aviso}
              </p>
            ) : null}
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t("Cancelar")}
            </Button>
            <Button onClick={() => void create()} disabled={saving || (!legalName && !tradeName && !cnpj)}>
              {saving ? t("Salvando…") : t("Criar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MolduraDoCadastro>
  );
}
