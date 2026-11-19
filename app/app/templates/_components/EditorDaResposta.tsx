"use client";

import { useT } from "@/hooks/i18n/useT";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import type { GrupoDeRespostas, MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { interpolateTemplate } from "@/lib/inbox/template-vars";
import { CaretLeft, Microphone } from "@/lib/ui/icons";
import { CamposDaResposta, ChavesDaResposta } from "./CamposDaResposta";
import { useFormularioDaResposta, type FormularioDaResposta } from "./useFormularioDaResposta";

/**
 * O contato de exemplo da prévia. É nome próprio e não passa por tradução: a
 * frase abaixo da prévia diz que é um exemplo, com este mesmo nome.
 */
const CONTATO_DE_EXEMPLO = "Maria Souza";

interface Props {
  /** A resposta em edição. `null` é uma resposta nova. */
  template: MessageTemplate | null;
  canShare: boolean;
  grupos: GrupoDeRespostas[];
  /** Voltar para a biblioteca: o "voltar", o "Cancelar" e o fim do salvar. */
  aoVoltar: () => void;
  /** Excluir a resposta em edição. Quem confirma é a janela daqui. */
  aoExcluir: (template: MessageTemplate) => void;
  excluindo: boolean;
}

/**
 * O EDITOR DA RESPOSTA RÁPIDA, EM TELA PRÓPRIA (base E, Etapa 3).
 *
 * Ocupa a área da tela no lugar da biblioteca, e não uma janela por cima dela:
 * à esquerda o formulário num cartão, à direita a prévia de como o cliente
 * recebe. No celular os dois cartões empilham, a prévia depois do formulário.
 *
 * A lógica do formulário (validação, envio de imagem e de áudio, a ordem das
 * escritas) é a de `useFormularioDaResposta`, a mesma de antes. O que este
 * arquivo acrescenta é só desenho: o "voltar", a prévia, e o "Excluir" no
 * rodapé, que chama a MESMA exclusão da lixeira do cartão.
 *
 * Quem monta este componente é `TemplatesClient`, e só para quem pode editar a
 * resposta: a régua de permissão continua lá (`canModify`).
 */
export function EditorDaResposta({
  template,
  canShare,
  grupos,
  aoVoltar,
  aoExcluir,
  excluindo,
}: Props) {
  const t = useT();
  const f = useFormularioDaResposta({ ativo: true, canShare, template, aoConcluir: aoVoltar });
  // O selo acompanha a chave "Compartilhar com a equipe" enquanto a resposta é
  // nova; depois de criada o dono não muda, e o selo é o da linha.
  const daEquipe = template ? template.owner_user_id === null : canShare && f.shared;

  return (
    <section
      data-testid="editor-da-resposta"
      aria-labelledby="editor-da-resposta-titulo"
      className="flex flex-col gap-4"
    >
      {/* Base E, revisão de 18/11/2026: a volta é um botão redondo ao lado do
          título, e não uma trilha acima dele (a seção 8 não quer rótulo acima
          do título); o título é de cartão, porque o grande da tela é o
          "Conversas" do cabeçalho. A explicação fica no computador: no celular
          ela empurrava o primeiro campo para a metade da tela. */}
      <div className="flex flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={aoVoltar}
            aria-label={t("Voltar para as respostas rápidas")}
            title={t("Voltar para as respostas rápidas")}
            className="-ml-1 grid size-11 shrink-0 place-items-center rounded-full text-accent-700 transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:size-9"
          >
            <CaretLeft aria-hidden className="size-5" />
          </button>
          <h2
            id="editor-da-resposta-titulo"
            className="ds-titulo-de-cartao max-w-full min-w-0 truncate text-foreground"
          >
            {f.title.trim() || (f.isEdit ? t("Editar resposta rápida") : t("Nova resposta rápida"))}
          </h2>
          <Badge variant={daEquipe ? "default" : "neutral"}>
            {t(daEquipe ? "Equipe" : "Pessoal")}
          </Badge>
        </div>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground max-md:hidden">
          {t(
            "Respostas rápidas: o texto cai no campo de escrever da conversa; a imagem e o áudio entram na fila de anexos, com prévia, e você revisa antes de enviar.",
          )}
        </p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card className="min-w-0 p-4 sm:p-5">
          <form onSubmit={f.onSubmit} className="space-y-4">
            <CamposDaResposta f={f} grupos={grupos} />
            <div className="space-y-3 border-t border-border pt-4">
              <ChavesDaResposta f={f} canShare={canShare} />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              {template && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={f.pending || excluindo}
                      className="text-destructive hover:bg-error-bg hover:text-destructive"
                    >
                      {t("Excluir")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("Excluir esta resposta rápida?")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("Essa ação não pode ser desfeita.")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
                      <AlertDialogAction onClick={() => aoExcluir(template)}>
                        {t("Excluir")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              <div className="ml-auto flex items-center gap-2">
                <Button type="button" variant="ghost" onClick={aoVoltar}>
                  {t("Cancelar")}
                </Button>
                <Button type="submit" disabled={f.pending || f.estourou}>
                  {f.isEdit ? t("Salvar") : t("Criar resposta rápida")}
                </Button>
              </div>
            </div>
          </form>
        </Card>

        <Card
          className="min-w-0 p-4 sm:p-5 lg:sticky lg:top-2"
          aria-labelledby="previa-da-resposta-titulo"
        >
          <h3 id="previa-da-resposta-titulo" className="ds-titulo-de-cartao text-foreground">
            {t("Como o cliente recebe")}
          </h3>
          <PreviaDaResposta f={f} />
        </Card>
      </div>
    </section>
  );
}

/**
 * A PRÉVIA: a mensagem num balão de conversa, do jeito que sai para o cliente.
 * As variáveis trocam pelo nome de um contato de exemplo, com a MESMA função
 * que o envio usa (`interpolateTemplate`); as imagens vêm antes do texto, que é
 * a legenda delas no envio.
 */
function PreviaDaResposta({ f }: { f: FormularioDaResposta }) {
  const t = useT();
  const texto = interpolateTemplate(f.body, { name: CONTATO_DE_EXEMPLO }).trim();
  const imagens = [
    ...f.mantidas.map((midia) => ({ chave: midia.storage_path, src: f.urlDaGravada(midia) })),
    ...f.novas.map((file, i) => ({ chave: `${file.name}-${i}`, src: f.urlsNovas[i] })),
  ];
  const vazia = texto === "" && imagens.length === 0 && !f.temAudio;

  return (
    <div data-testid="previa-da-resposta" className="mt-3 flex flex-col gap-3">
      {vazia ? (
        <p className="rounded-lg bg-surface-elevated px-3.5 py-6 text-center text-[15px] leading-snug text-muted-foreground lg:text-sm">
          {t("Escreva a mensagem ou escolha um arquivo para ver a prévia.")}
        </p>
      ) : (
        <div className="flex justify-end rounded-lg bg-surface-elevated p-3 sm:p-4">
          <div className="flex max-w-[92%] min-w-0 flex-col gap-2 rounded-2xl rounded-br-sm bg-success-bg p-2.5 text-foreground">
            {imagens.length > 0 && (
              <div className={imagens.length > 1 ? "grid grid-cols-2 gap-1" : "grid gap-1"}>
                {imagens.map((imagem) => (
                  <img
                    key={imagem.chave}
                    src={imagem.src}
                    alt=""
                    className="max-h-56 w-full rounded-lg object-cover"
                  />
                ))}
              </div>
            )}
            {texto !== "" && (
              <p className="px-1 text-[15px] leading-normal break-words whitespace-pre-wrap lg:text-sm">
                {texto}
              </p>
            )}
            {f.temAudio && (
              <p className="inline-flex min-w-0 items-center gap-2 self-start rounded-full bg-surface px-3 py-1.5 text-[13px] font-medium text-foreground">
                <Microphone aria-hidden className="size-4 shrink-0 text-accent-500" />
                <span className="truncate">{f.arquivo ? f.arquivo.name : t("Áudio")}</span>
              </p>
            )}
          </div>
        </div>
      )}
      <p className="text-[13px] leading-snug text-muted-foreground">
        {t("Prévia com o contato de exemplo")} {CONTATO_DE_EXEMPLO}.{" "}
        {t("Na conversa entra o nome de quem recebe.")}
      </p>
    </div>
  );
}
