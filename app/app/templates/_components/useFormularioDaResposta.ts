"use client";

import { useT } from "@/hooks/i18n/useT";
import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import type { MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { lerRespostaRapida } from "@/lib/inbox/resposta-rapida";
import { useUploadTemplateMedia } from "@/hooks/templates/useUploadTemplateMedia";
import {
  MAXIMO_DE_MIDIAS,
  TAMANHO_MAXIMO_DA_MIDIA,
  TAMANHO_MAXIMO_DO_AUDIO,
  ehMidiaDeAudio,
  midiaDeAudioDe,
  type MidiaDeTemplate,
} from "@/lib/templates/midias";

const TEMPLATES_KEY = ["message-templates"];

/** O valor do seletor para "sem grupo": o Radix não aceita item de valor vazio. */
export const SEM_GRUPO = "__sem_grupo__";

/** O teto do corpo, o mesmo do campo e da rota. */
export const MAXIMO_DA_MENSAGEM = 4096;

interface CreateInput {
  title: string;
  body: string;
  shortcut?: string;
  shared?: boolean;
  /** "Mostrar na barra do Inbox" (#3282) — ausente é ligado. */
  mostrar_na_barra?: boolean;
  /** O grupo (#3245) — `null` é sem grupo, a lista plana. */
  grupo_id?: string | null;
}

interface UpdateInput {
  id: string;
  title: string;
  body: string;
  shortcut: string | null;
  midias?: MidiaDeTemplate[];
  midias_esperadas: MidiaDeTemplate[];
  /** "Mostrar na barra do Inbox" (#3282). */
  mostrar_na_barra?: boolean;
  /** O grupo (#3245): `null` desvincula. */
  grupo_id?: string | null;
}

export interface OpcoesDoFormulario {
  /**
   * O formulário está na tela. Toda vez que ele passa a estar (ou que a
   * resposta editada troca), os campos voltam ao que a resposta tem gravado.
   */
  ativo: boolean;
  canShare: boolean;
  template?: MessageTemplate | null;
  /** Sair do formulário: fechar a janela, ou voltar para a biblioteca. */
  aoConcluir: () => void;
}

/**
 * O FORMULÁRIO DA RESPOSTA RÁPIDA (#3009 sobre a tela da #2526/#2833): texto,
 * imagem e áudio, cada um OPCIONAL e combinável.
 *
 * Este hook é o miolo que morava dentro de `TemplateFormDialog`. Saiu de lá na
 * base E (Etapa 3), quando o editor passou a ocupar a tela no lugar da
 * biblioteca: a janela e o editor desenham os mesmos campos sobre a MESMA
 * lógica, e nenhuma regra abaixo mudou na mudança.
 *
 * ─── O que mudou na #3009, e por quê ────────────────────────────────────────
 *
 * Havia um seletor de TIPO ("Texto" ou "Áudio") que era um modo do formulário:
 * no modo texto a mensagem era `required` e não havia campo de áudio; no modo
 * áudio não havia texto nem imagem. O preço disso, medido contra o que a #3009
 * pede: só imagem não existia (o texto era obrigatório) e NENHUMA combinação
 * com áudio existia — texto+áudio, imagem+áudio e texto+imagem+áudio.
 *
 * Agora são três seções independentes, na mesma tela, e o que o operador
 * preencher é o que a resposta leva. O dado não mudou de forma: `body` é o
 * texto e `midias` é a lista de arquivos (imagem OU áudio), como desde a #2526 —
 * o que mudou é que o formulário deixou de impor UM modo.
 *
 * Quem diz se o conjunto é uma resposta rápida válida é `lerRespostaRapida`
 * (`lib/inbox/resposta-rapida.ts`): a MESMA régua que a barra do Inbox desenha
 * e que o envio consulta. Sem ela, três seções independentes permitiriam salvar
 * uma resposta sem nada — o botão que não prepara nada.
 *
 * ─── A ordem das escritas, que continua importando ──────────────────────────
 *
 *   CRIAR    primeiro o template, depois os arquivos: a rota de upload precisa
 *            do id. Falha de confirmação conserva a linha: um upload pode ter
 *            persistido mesmo sem entregar a resposta ao formulário. O
 *            formulário fecha para que outro clique não crie uma segunda
 *            resposta.
 *   EDITAR   o áudio NOVO substitui o antigo pela mesma rota, inclusive no teto
 *            de cinco, sem apagar o que funcionava antes do sucesso. As
 *            imagens sobem DEPOIS do PATCH que remove (o teto de 5 vale a cada
 *            upload — #2526). "Sai" é medido contra o que o FORM conhece, não
 *            contra a prop `template`: no retry depois de um upload que falhou,
 *            o form já sabe que a imagem removida saiu.
 */
export function useFormularioDaResposta({ ativo, canShare, template, aoConcluir }: OpcoesDoFormulario) {
  const t = useT();
  const isEdit = !!template;
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [shortcut, setShortcut] = React.useState("");
  const [shared, setShared] = React.useState(false);
  /**
   * "Mostrar na barra do Inbox" (#3282). Nasce LIGADO — o default da coluna e o
   * comportamento de quem já usava o produto.
   */
  const [mostrarNaBarra, setMostrarNaBarra] = React.useState(true);
  /** O grupo escolhido (#3245). `SEM_GRUPO` = lista plana, o estado de sempre. */
  const [grupoId, setGrupoId] = React.useState<string>(SEM_GRUPO);
  // O arquivo de áudio escolhido NESTA edição; quando null, o recurso continua
  // com o áudio que já tem em `midias` (`audioAtual`).
  const [arquivo, setArquivo] = React.useState<File | null>(null);
  const [removerAudio, setRemoverAudio] = React.useState(false);
  /**
   * A LISTA persistida da resposta rápida e as mudanças ainda pendentes:
   * motivo:
   *
   *  `midiasGravadas` o snapshot completo, atualizado pela resposta de CADA
   *              escrita. Áudio/preview e o próximo CAS leem essa mesma lista.
   *  `removidas` o que o operador tirou NESTA edição: nada sai do bucket antes
   *              do Salvar — cancelar tem de devolver o template inteiro.
   *  `novas`     os arquivos escolhidos, que só sobem no Salvar (a rota gera o
   *              caminho e devolve a lista gravada).
   */
  const [midiasGravadas, setMidiasGravadas] = React.useState<MidiaDeTemplate[]>([]);
  const [removidas, setRemovidas] = React.useState<string[]>([]);
  const [novas, setNovas] = React.useState<File[]>([]);

  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: async (input: CreateInput) =>
      apiClient.post<{ data: MessageTemplate }>("/api/v1/message-templates", input),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
  });
  const update = useMutation({
    mutationFn: async ({ id, ...input }: UpdateInput) =>
      apiClient.patch<{ data: MessageTemplate & { midias: MidiaDeTemplate[] } }>(`/api/v1/message-templates/${id}`, input),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_KEY }),
  });
  const upload = useUploadTemplateMedia();
  const pending = create.isPending || update.isPending || upload.isPending;

  /** A LISTA da linha, na ordem gravada — a posição é a URL da prévia. */
  const listaDa = midiasGravadas;
  const gravadas = midiasGravadas.filter((m) => !ehMidiaDeAudio(m));
  /** A entrada de áudio do recurso editado, se houver (#2833). */
  const audioAtual = midiaDeAudioDe(listaDa);

  const urlsNovas = React.useMemo(() => novas.map((file) => URL.createObjectURL(file)), [novas]);
  React.useEffect(
    () => () => {
      for (const url of urlsNovas) URL.revokeObjectURL(url);
    },
    [urlsNovas],
  );

  React.useEffect(() => {
    if (!ativo) return;
    setTitle(template?.title ?? "");
    setBody(template?.body ?? "");
    setShortcut(template?.shortcut ?? "");
    setShared(template ? template.owner_user_id === null : false);
    // Ausente = ligado: linha anterior à coluna (e template recém-criado) aparece.
    setMostrarNaBarra(template ? template.mostrar_na_barra !== false : true);
    setGrupoId(template?.grupo_id ?? SEM_GRUPO);
    setArquivo(null);
    setRemoverAudio(false);
    setMidiasGravadas((template?.midias ?? []) as MidiaDeTemplate[]);
    setRemovidas([]);
    setNovas([]);
  }, [ativo, template]);

  const mantidas = gravadas.filter((m) => !removidas.includes(m.storage_path));
  const outrosAudios = midiasGravadas.filter((m) => ehMidiaDeAudio(m) && m.storage_path !== audioAtual?.storage_path);
  const audiosFinais = outrosAudios.length + (arquivo || (audioAtual && !removerAudio) ? 1 : 0);
  /**
   * O TETO DE 5 MÍDIAS (#2526) conta TUDO o que a resposta leva. Desde a #3009 o
   * áudio é uma mídia como as imagens, não um modo à parte: 5 imagens + 1 áudio
   * estouraria o CHECK do banco, e a tela tem de dizer isso ANTES do upload.
   * Áudio escolhido para TROCAR o atual ocupa uma vaga, não duas.
   */
  const total = mantidas.length + novas.length + audiosFinais;
  const estourou = total > MAXIMO_DE_MIDIAS;

  /**
   * O preview da mídia JÁ gravada sai da própria rota de leitura. O índice é a
   * POSIÇÃO na linha — inclusive quando há uma entrada de áudio antes das
   * imagens: `gravadas` filtra o áudio, mas a rota serve por posição na lista
   * do banco.
   */
  function urlDaGravada(midia: MidiaDeTemplate): string {
    const indice = listaDa.findIndex((m) => m.storage_path === midia.storage_path);
    return `/api/v1/message-templates/${template?.id}/midias/${indice}`;
  }

  function escolherArquivos(lista: FileList | null) {
    if (!lista) return;
    const aceitas: File[] = [];
    for (const file of Array.from(lista)) {
      // A MESMA régua da rota (que confere pela ASSINATURA dos bytes): aqui é
      // só o aviso honesto antes do upload, não a autorização.
      if (!/^image\/(jpeg|png)$/.test(file.type)) {
        toast.error(t("A imagem precisa ser JPG ou PNG."));
        continue;
      }
      if (file.size > TAMANHO_MAXIMO_DA_MIDIA) {
        toast.error(t("A imagem precisa ter até 5 MB."));
        continue;
      }
      aceitas.push(file);
    }
    if (aceitas.length) setNovas((atual) => [...atual, ...aceitas]);
  }

  function escolherAudio(lista: FileList | null) {
    const file = lista?.[0] ?? null;
    if (!file) {
      setArquivo(null);
      return;
    }
    // Aviso antes do upload; quem decide é a rota, pelos bytes. O teto é o do
    // ÁUDIO (16 MB), não o da imagem.
    if (!/^audio\//.test(file.type)) {
      toast.error(t("O arquivo precisa ser de áudio."));
      return;
    }
    // M4A (o padrão do gravador do iPhone e do Mac) e WebM a rota recusa com
    // 415. Recusar AQUI, antes de o template existir, é o que impede a criação
    // de deixar uma resposta rápida sem o conteúdo que o operador escolheu.
    if (/^audio\/(mp4|x-m4a|m4a|webm)$/.test(file.type)) {
      toast.error(t("O áudio precisa ser OGG, MP3, AAC, AMR ou WAV."));
      return;
    }
    if (file.size > TAMANHO_MAXIMO_DO_AUDIO) {
      toast.error(t("O áudio precisa ter até 16 MB."));
      return;
    }
    setArquivo(file);
  }

  /**
   * A variável clicada entra ONDE O CURSOR ESTÁ no campo da mensagem (ou no
   * fim, sem o campo) e o cursor fica logo depois dela, para a pessoa seguir
   * escrevendo. Acima do teto do campo, nada entra: cortar a variável no meio
   * gravaria um `{{primeiro_no` que iria literal para o cliente.
   *
   * O campo chega por argumento, de quem o desenha: o que este hook devolve não
   * carrega `ref`, para poder ser lido durante o render.
   */
  function inserirVariavel(variavel: string, campo: HTMLTextAreaElement | null) {
    const inicio = campo?.selectionStart ?? body.length;
    const fim = campo?.selectionEnd ?? body.length;
    const novo = body.slice(0, inicio) + variavel + body.slice(fim);
    if (novo.length > MAXIMO_DA_MENSAGEM) return;
    setBody(novo);
    const cursor = inicio + variavel.length;
    // Depois do render: o valor do campo ainda é o antigo neste instante.
    requestAnimationFrame(() => {
      campo?.focus();
      campo?.setSelectionRange(cursor, cursor);
    });
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    /**
     * A RÉGUA, ANTES DE QUALQUER ESCRITA (#3009). As três seções são opcionais,
     * então o formulário pode chegar aqui sem conteúdo nenhum — e salvar isso
     * criaria o botão que não prepara nada na barra do Inbox. A contagem sai dos
     * CAMPOS (no cadastro o template ainda não existe; um arquivo escolhido
     * ainda é `File`) e a pergunta é a mesma que a barra e o envio fazem.
     */
    const leitura = lerRespostaRapida({
      texto: body,
      imagens: mantidas.length + novas.length,
      audios: audiosFinais,
    });
    if (!leitura.ok) {
      toast.error(t(leitura.motivo));
      return;
    }

    // Sair do formulário acontece UMA vez por envio. Na janela, fechar duas
    // vezes não custava nada; no editor, sair é voltar uma página no histórico
    // do navegador, e voltar duas tiraria a pessoa da tela.
    let saiu = false;
    const sair = () => {
      if (saiu) return;
      saiu = true;
      aoConcluir();
    };

    try {
      if (isEdit) {
        let persistidas = midiasGravadas;
        const receberLista = (lista: MidiaDeTemplate[]) => {
          persistidas = lista;
          setMidiasGravadas(lista);
        };
        let audioPendente = arquivo;
        // A troca é uma única escrita da lista pela rota de upload, mesmo no
        // teto5. Recusa anterior à escrita conserva a versão anterior; perda
        // da confirmação exige recarregar, sem apagar objetos por hipótese.
        if (audioPendente && audioAtual) {
          receberLista(await upload.mutateAsync({
            templateId: template.id,
            file: audioPendente,
            midiasEsperadas: persistidas,
            substituirAudio: audioAtual.storage_path,
          }));
          setArquivo(null);
          setRemoverAudio(false);
          audioPendente = null;
        }

        const listaFinal = persistidas.filter((m) =>
          !removidas.includes(m.storage_path) &&
          !(removerAudio && !arquivo && m.storage_path === audioAtual?.storage_path),
        );
        const resposta = await update.mutateAsync({
          id: template.id,
          title,
          body,
          shortcut: shortcut.trim() || null,
          mostrar_na_barra: mostrarNaBarra,
          grupo_id: grupoId === SEM_GRUPO ? null : grupoId,
          midias_esperadas: persistidas,
          ...(listaFinal.length !== persistidas.length ? { midias: listaFinal } : {}),
        });
        receberLista(resposta.data.midias);
        setRemovidas([]);
        setRemoverAudio(false);

        // Sem áudio anterior, o PATCH pode abrir a vaga de uma imagem removida.
        if (audioPendente) {
          receberLista(await upload.mutateAsync({
            templateId: template.id, file: audioPendente, midiasEsperadas: persistidas,
          }));
          setArquivo(null);
        }

        // Cada upload usa a resposta do anterior, inclusive no retry parcial.
        for (const file of novas) {
          receberLista(await upload.mutateAsync({
            templateId: template.id, file, midiasEsperadas: persistidas,
          }));
          setNovas((atual) => atual.filter((f) => f !== file));
        }
        toast.success(t("Resposta rápida atualizada."));
      } else {
        const criado = await create.mutateAsync({
          title,
          body,
          shortcut: shortcut.trim() || undefined,
          shared: canShare ? shared : false,
          mostrar_na_barra: mostrarNaBarra,
          grupo_id: grupoId === SEM_GRUPO ? null : grupoId,
        });
        // A partir daqui o template JÁ existe: deixar o formulário aberto faria
        // o próximo clique criar um segundo. O `finally` fecha mesmo quando o
        // upload falha — a mídia que não subiu entra pela edição, que é onde
        // ela aparece de qualquer forma.
        const subir = [...novas, ...(arquivo ? [arquivo] : [])];
        let persistidas = criado.data.midias ?? [];
        try {
          for (const file of subir) {
            persistidas = await upload.mutateAsync({
              templateId: criado.data.id, file, midiasEsperadas: persistidas,
            });
          }
        } catch (erro) {
          toast.error(t("A resposta já foi criada. Confira a lista antes de tentar novamente."));
          throw erro;
        } finally {
          // Ausência de confirmação não prova ausência de conteúdo. Inclusive
          // um 409 pode ter preservado a mídia de outro escritor. Sem rollback
          // atômico comprovado, conservar é preferível a apagar essa referência.
          qc.invalidateQueries({ queryKey: TEMPLATES_KEY });
          sair();
        }
        toast.success(t("Resposta rápida criada."));
      }
      sair();
    } catch {
      /* erro já mostrado pelo showApiError */
    }
  };

  return {
    isEdit,
    pending,
    estourou,
    onSubmit,
    // Campos de texto e as duas chaves.
    title,
    setTitle,
    body,
    setBody,
    shortcut,
    setShortcut,
    shared,
    setShared,
    mostrarNaBarra,
    setMostrarNaBarra,
    grupoId,
    setGrupoId,
    inserirVariavel,
    // Imagens.
    mantidas,
    novas,
    urlsNovas,
    urlDaGravada,
    escolherArquivos,
    removerGravada: (midia: MidiaDeTemplate) => setRemovidas((atual) => [...atual, midia.storage_path]),
    removerNova: (indice: number) => setNovas((atual) => atual.filter((_, j) => j !== indice)),
    // Áudio.
    arquivo,
    audioAtual,
    removerAudio,
    alternarRemocaoDoAudio: () => setRemoverAudio((atual) => !atual),
    escolherAudio,
    /** A resposta, como está no formulário, leva áudio. */
    temAudio: audiosFinais > 0,
  };
}

export type FormularioDaResposta = ReturnType<typeof useFormularioDaResposta>;
