"use client";

import { useT } from "@/hooks/i18n/useT";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { GrupoDeRespostas } from "@/hooks/inbox/useMessageTemplates";
import { Microphone, Plus, X } from "@/lib/ui/icons";
import {
  MAXIMO_DA_MENSAGEM,
  SEM_GRUPO,
  type FormularioDaResposta,
} from "./useFormularioDaResposta";

/**
 * OS CAMPOS DA RESPOSTA RÁPIDA, na ordem do desenho da base E: título, atalho,
 * grupo, mensagem com as variáveis clicáveis, imagens e áudio.
 *
 * Um componente só para a janela (`TemplateFormDialog`) e para o editor em tela
 * própria (`EditorDaResposta`): os dois desenham o MESMO formulário, com os
 * mesmos `id` e rótulos, e quem guarda o estado é `useFormularioDaResposta`.
 */
export function CamposDaResposta({
  f,
  grupos,
}: {
  f: FormularioDaResposta;
  /**
   * Os grupos da organização (#3245). Vazio = o recurso não existe para esta
   * empresa, e o campo de grupo NEM APARECE: quem nunca criou grupo vê o
   * formulário de sempre.
   */
  grupos: GrupoDeRespostas[];
}) {
  const t = useT();
  // O campo da mensagem, para a variável clicada entrar onde o cursor está.
  const refDaMensagem = React.useRef<HTMLTextAreaElement | null>(null);
  // As variáveis que a mensagem aceita. São só estas duas: quem troca o texto é
  // `interpolateTemplate` (`lib/inbox/template-vars.ts`), e variável que ela
  // não conhece vai literal para o cliente. A lista não aceita uma terceira sem
  // a interpolação aprender primeiro.
  const variaveis = [
    { rotulo: t("Primeiro nome"), marcacao: "{{primeiro_nome}}" },
    { rotulo: t("Nome"), marcacao: "{{nome}}" },
  ];
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="tpl-title">{t("Título")}</Label>
        <Input
          id="tpl-title"
          value={f.title}
          onChange={(e) => f.setTitle(e.target.value)}
          placeholder={t("Saudação inicial")}
          minLength={1}
          maxLength={80}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tpl-shortcut">{t("Atalho (opcional)")}</Label>
        <Input
          id="tpl-shortcut"
          value={f.shortcut}
          onChange={(e) => f.setShortcut(e.target.value)}
          placeholder={t("oi")}
          maxLength={40}
        />
      </div>
      {/* O GRUPO (#3245): o campo só existe quando a organização tem grupo.
          Sem grupo cadastrado, o formulário é o de sempre: o "opcional"
          vale também para o desenho, não só para o dado. */}
      {grupos.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="tpl-grupo">{t("Grupo (opcional)")}</Label>
          <Select value={f.grupoId} onValueChange={f.setGrupoId}>
            <SelectTrigger id="tpl-grupo">
              <SelectValue placeholder={t("Sem grupo")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_GRUPO}>{t("Sem grupo")}</SelectItem>
              {grupos.map((grupo) => (
                <SelectItem key={grupo.id} value={grupo.id}>
                  {grupo.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[13px] leading-snug text-muted-foreground">
            {t(
              "Organize as respostas por etapa da venda. Sem grupo, ela continua na lista de sempre.",
            )}
          </p>
        </div>
      )}
      {/*
        TEXTO (#3009): deixou de ser obrigatório. Era ele que impedia a
        resposta de SÓ IMAGEM, um dos formatos que a issue pede.
      */}
      <div className="space-y-2">
        <Label htmlFor="tpl-body">{t("Mensagem")}</Label>
        <Textarea
          id="tpl-body"
          ref={refDaMensagem}
          value={f.body}
          onChange={(e) => f.setBody(e.target.value)}
          placeholder={t("Oi {{primeiro_nome}}, tudo bem?")}
          maxLength={MAXIMO_DA_MENSAGEM}
          rows={5}
        />
        {/* As variáveis, clicáveis: entram onde o cursor está. */}
        <div role="group" aria-label={t("Inserir variável")} className="flex flex-wrap gap-2">
          {variaveis.map((variavel) => (
            <button
              key={variavel.marcacao}
              type="button"
              onClick={() => f.inserirVariavel(variavel.marcacao, refDaMensagem.current)}
              className="inline-flex min-h-11 items-center rounded-full bg-accent-soft px-3.5 text-[13px] font-medium text-accent-700 transition-[background-color,scale] duration-fast ease-out hover:bg-accent-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden active:scale-[0.98] lg:min-h-8"
            >
              {variavel.rotulo}
            </button>
          ))}
        </div>
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t("Texto, imagem e áudio são opcionais: preencha o que a resposta leva.")}
        </p>
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t('Para não depender do dado, ponha um texto de reserva: {{primeiro_nome|"aluno"}}.')}
        </p>
      </div>
      {/*
        AS IMAGENS (#2526): o operador carrega as dele, sem depender do
        catálogo de produtos. Prévia e remoção existem porque a aprovação é
        dele: o que entra na conversa tem de ser o que ele viu aqui.
      */}
      <div className="space-y-2">
        <Label htmlFor="tpl-midias">{t("Imagens (opcional)")}</Label>
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t("JPG ou PNG, até 5 MB por imagem. A imagem vai junto com o texto.")}
        </p>
        <div className="flex flex-wrap items-start gap-3">
          {f.mantidas.map((midia) => (
            <Miniatura
              key={midia.storage_path}
              src={f.urlDaGravada(midia)}
              alt={t("Imagem da resposta rápida")}
              rotuloDeRemover={t("Remover imagem")}
              aoRemover={() => f.removerGravada(midia)}
            />
          ))}
          {f.novas.map((file, i) => (
            <Miniatura
              key={`${file.name}-${i}`}
              src={f.urlsNovas[i]}
              alt={t("Prévia da imagem")}
              rotuloDeRemover={t("Remover imagem")}
              aoRemover={() => f.removerNova(i)}
            />
          ))}
          <div className="relative">
            <Input
              id="tpl-midias"
              type="file"
              accept="image/jpeg,image/png"
              multiple
              className="peer sr-only"
              onChange={(e) => {
                f.escolherArquivos(e.target.files);
                // Sem isto, escolher o MESMO arquivo duas vezes seguidas não
                // disparava `change` — e a segunda escolha some em silêncio.
                e.target.value = "";
              }}
            />
            <Label
              htmlFor="tpl-midias"
              className="flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border-strong px-1 text-center text-xs leading-tight text-muted-foreground transition-colors duration-fast peer-focus-visible:ring-2 peer-focus-visible:ring-ring hover:bg-surface-elevated hover:text-foreground"
            >
              <Plus aria-hidden className="size-4" />
              {t("Adicionar imagem")}
            </Label>
          </div>
        </div>
        {f.estourou && (
          <p className="text-[13px] leading-snug text-destructive">
            {t("Cada resposta rápida tem no máximo 5 mídias.")}
          </p>
        )}
      </div>
      {/*
        O ÁUDIO (#2833) deixou de ser um MODO e virou uma seção ao lado das
        outras (#3009): era o modo que impedia texto+áudio, imagem+áudio e
        texto+imagem+áudio, e é o mesmo arquivo de antes — uma entrada de
        `midias`, gravada pela MESMA rota das imagens.
      */}
      <div className="space-y-2">
        <Label htmlFor="tpl-audio">{t("Áudio (opcional)")}</Label>
        {/* O mesmo arranjo das imagens: o campo nativo fica para o leitor de
            tela e o teclado, e quem se vê é o botão. O nativo escrevia "Choose
            File / No file chosen", na língua do navegador e não na da tela. */}
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="relative">
            <Input
              id="tpl-audio"
              type="file"
              accept=".ogg,.opus,.mp3,.aac,.amr,.wav"
              className="peer sr-only"
              onChange={(e) => f.escolherAudio(e.target.files)}
            />
            <Label
              htmlFor="tpl-audio"
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border-strong px-4 text-sm font-medium text-foreground transition-colors duration-fast peer-focus-visible:ring-2 peer-focus-visible:ring-ring hover:bg-surface-elevated lg:min-h-9"
            >
              <Microphone aria-hidden className="size-4" />
              {t("Escolher áudio")}
            </Label>
          </div>
          {/* Na edição com áudio gravado, quem fala é o tocador logo abaixo. */}
          {f.arquivo || !f.audioAtual || f.removerAudio ? (
            <span className="min-w-0 truncate text-[13px] text-muted-foreground">
              {f.arquivo ? f.arquivo.name : t("Nenhum arquivo escolhido")}
            </span>
          ) : null}
        </div>
        {/* A prévia do áudio ATUAL sai da mesma rota das imagens (por
            posição): é o arquivo que o recurso já tem em `midias`. */}
        {f.audioAtual && !f.arquivo && !f.removerAudio && (
          <audio
            controls
            preload="none"
            src={f.urlDaGravada(f.audioAtual)}
            className="h-9 w-full"
            aria-label={t("Áudio da resposta rápida")}
          />
        )}
        {f.audioAtual && !f.arquivo && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={f.pending}
            onClick={f.alternarRemocaoDoAudio}
          >
            {f.removerAudio ? t("Desfazer remoção do áudio") : t("Remover áudio")}
          </Button>
        )}
        <p className="text-[13px] leading-snug text-muted-foreground">
          {f.removerAudio && !f.arquivo
            ? t("O áudio será removido ao salvar.")
            : f.audioAtual && !f.arquivo
              ? t("Áudio carregado nesta edição. Escolha outro arquivo para substituir.")
              : t(
                  "O áudio fica na biblioteca e entra na conversa pela fila de anexos, como o `/`.",
                )}
        </p>
      </div>
    </>
  );
}

/**
 * AS DUAS CHAVES da resposta: compartilhar com a equipe (só quem pode) e
 * mostrar na barra da conversa.
 */
export function ChavesDaResposta({ f, canShare }: { f: FormularioDaResposta; canShare: boolean }) {
  const t = useT();
  return (
    <>
      {canShare && (
        <div className="flex items-center gap-3">
          <Switch
            id="tpl-shared"
            checked={f.shared}
            onCheckedChange={f.setShared}
            disabled={f.isEdit}
          />
          <Label htmlFor="tpl-shared">{t("Compartilhar com a equipe")}</Label>
        </div>
      )}
      {/*
        "MOSTRAR NA BARRA DO INBOX" (#3282): o liga/desliga por resposta
        rápida. Nasce LIGADO (default da coluna e da tela): quem já usava o
        produto continua vendo tudo na barra. Desmarcado, o botão sai da
        barra e a resposta CONTINUA no atalho `/` — a dica abaixo diz isso,
        porque a confusão natural é achar que apagar da barra apaga a resposta.
      */}
      <div className="space-y-1">
        <div className="flex items-center gap-3">
          <Switch
            id="tpl-na-barra"
            checked={f.mostrarNaBarra}
            onCheckedChange={f.setMostrarNaBarra}
          />
          <Label htmlFor="tpl-na-barra">{t("Mostrar na barra da conversa")}</Label>
        </div>
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t("Desmarcado, a resposta sai da barra da conversa e continua no atalho /.")}
        </p>
      </div>
    </>
  );
}

/** Uma imagem da resposta, com o botão de tirar no canto. */
function Miniatura({
  src,
  alt,
  rotuloDeRemover,
  aoRemover,
}: {
  src: string | undefined;
  alt: string;
  rotuloDeRemover: string;
  aoRemover: () => void;
}) {
  return (
    <div className="relative">
      <img src={src} alt={alt} className="size-20 rounded-lg border border-border object-cover" />
      {/* O X mede 24px; `ds-alvo-44` estende o toque a 44px no celular. O
          invólucro existe porque a classe põe `position: relative` no botão. */}
      <span className="absolute -top-2 -right-2">
        <button
          type="button"
          onClick={aoRemover}
          aria-label={rotuloDeRemover}
          className="ds-alvo-44 grid size-6 place-items-center rounded-full bg-surface text-muted-foreground shadow-md transition-colors duration-fast hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
        >
          <X className="size-3" aria-hidden />
        </button>
      </span>
    </div>
  );
}
