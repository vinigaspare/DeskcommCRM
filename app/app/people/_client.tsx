"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CaretRight, MagnifyingGlass, Plus, UserCircle } from "@/lib/ui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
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

import { BuscaDoCadastro, EsqueletoDeLinhas, MolduraDoCadastro } from "../companies/_moldura";

interface PersonRow {
  id: string;
  full_name: string;
  email: string | null;
  updated_at: string;
}

export function PeopleListClient() {
  const t = useT();
  const [rows, setRows] = useState<PersonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [falhaAoCarregar, setFalhaAoCarregar] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = search ? `?search=${encodeURIComponent(search)}` : "";
    try {
      const res = await fetch(`/api/v1/people${qs}`);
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

  async function create() {
    setSaving(true);
    const res = await fetch("/api/v1/people", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: fullName, email: email || null }),
    });
    setSaving(false);
    if (res.ok) {
      setCreateOpen(false);
      setFullName("");
      setEmail("");
      void load();
    }
  }

  const abrirNova = () => setCreateOpen(true);

  return (
    <MolduraDoCadastro
      atual="pessoas"
      busca={
        <BuscaDoCadastro
          valor={searchInput}
          aoMudar={setSearchInput}
          rotulo={t("Buscar por nome ou e-mail")}
        />
      }
    >
      <h2 className="sr-only">{t("Pessoas")}</h2>
      <NoCabecalho>
        <Button
          type="button"
          onClick={abrirNova}
          aria-label={t("Nova pessoa")}
          className="max-md:w-11 max-md:px-0"
        >
          <Plus weight="bold" /> <span className="max-md:sr-only">{t("Nova pessoa")}</span>
        </Button>
      </NoCabecalho>

      <p className="px-1 text-sm text-muted-foreground">
        {t("Decisores e contatos de cada empresa. Os telefones ficam em Contatos.")}
      </p>

      {loading && rows.length === 0 ? (
        <EsqueletoDeLinhas redondo />
      ) : falhaAoCarregar ? (
        <Card className="flex flex-col items-start gap-3 p-5" role="alert">
          <p className="text-sm">{t("Não foi possível carregar as pessoas.")}</p>
          <Button type="button" variant="outline" onClick={() => void load()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : rows.length === 0 ? (
        <Card className="px-6">
          {search ? (
            <EmptyState
              icon={MagnifyingGlass}
              headline={t("Nenhuma pessoa encontrada.")}
              subcopy={t("Tente outro nome ou outro e-mail.")}
            />
          ) : (
            <EmptyState
              icon={UserCircle}
              headline={t("Nenhuma pessoa ainda.")}
              subcopy={t("Cadastre quem decide em cada empresa.")}
              primary={{ label: t("Nova pessoa"), onClick: abrirNova }}
            />
          )}
        </Card>
      ) : (
        <ul
          data-testid="lista-de-pessoas"
          className="flex flex-col gap-2 lg:gap-1 lg:rounded-xl lg:bg-surface lg:p-2 lg:shadow-sm"
        >
          {rows.map((p) => (
            <li key={p.id}>
              <Link
                href={`/app/people/${p.id}`}
                className="flex min-h-[76px] items-center gap-3 rounded-xl bg-surface px-4 py-3 shadow-sm transition-[background-color,scale] duration-fast ease-out hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden active:scale-[0.99] lg:shadow-none"
              >
                <AvatarDoContato nome={p.full_name} className="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold tracking-tight lg:text-sm">
                    {p.full_name}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {p.email || t("Sem e-mail")}
                  </span>
                </span>
                <CaretRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Nova pessoa")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{t("Nome completo")}</Label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>E-mail</Label>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t("Cancelar")}
            </Button>
            <Button disabled={!fullName.trim() || saving} onClick={() => void create()}>
              {t("Criar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MolduraDoCadastro>
  );
}
