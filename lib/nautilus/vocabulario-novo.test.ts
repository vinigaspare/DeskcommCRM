/**
 * Nautilus (passo 2.3 do pós-virada): o vocabulário novo é o texto original.
 *
 * Na repaginação (Etapa 14) as 89 frases abaixo eram trocadas na hora de
 * mostrar, por um arquivo à parte (`lib/nautilus/vocabulario.ts`, lido pelo
 * `useT`). No 2.3 a frase nova passou a ser a escrita no código e a chave do
 * `dicionario.ts` (com o espanhol dela), e o arquivo saiu. Este teste impede
 * a frase antiga de voltar como texto de tela: ela não é chave do dicionário e
 * nenhum `t()` a pede.
 *
 * Para trocar uma frase de novo, mude o código e o dicionário juntos; não
 * existe mais camada de troca.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { DICIONARIO, traduzir } from "@/lib/i18n/dicionario";

/** [frase antiga, frase de hoje] */
const TROCADAS: ReadonlyArray<readonly [string, string]> = [
  ["Novo Lead", "Novo negócio"],
  ["Criar lead", "Criar negócio"],
  ["Editar lead", "Editar negócio"],
  ["Ações do lead", "Ações do negócio"],
  ["Lead atualizado", "Negócio atualizado"],
  ["Salve o lead antes de anexar arquivos.", "Salve o negócio antes de anexar arquivos."],
  ["Nenhum lead nesta pipeline ainda.", "Nenhum negócio neste funil ainda."],
  ["Crie um lead manualmente neste pipeline.", "Crie um negócio à mão neste funil."],
  ["Sem contato, este lead não recebe WhatsApp nem entra nas automações.", "Sem contato, este negócio não recebe WhatsApp nem entra nas automações."],
  ["Importar leads de uma planilha", "Importar negócios de uma planilha"],
  ["leads criados", "negócios criados"],
  ["Campos do lead neste funil", "Campos do negócio neste funil"],
  ["Leads", "Negócios"],
  ["lead(s) e", "negócio(s) e"],
  ["Inbox", "Conversas"],
  ["Abrir esta conversa no Inbox", "Abrir esta conversa"],
  ["Abrir conversa no Inbox", "Abrir conversa"],
  ["no Inbox", "em Conversas"],
  ["Novas conversas do Inbox entram em…", "Novas conversas entram em…"],
  ["Etapa de entrada das conversas do Inbox", "Etapa de entrada das conversas novas"],
  ["Macros da Inbox", "Macros das conversas"],
  ["Instagram conectado. As mensagens do Direct aparecem na Inbox.", "Instagram conectado. As mensagens do Direct aparecem em Conversas."],
  ["Caixa conectada. Os e-mails que chegarem a partir de agora aparecem na Inbox.", "Caixa conectada. Os e-mails que chegarem a partir de agora aparecem em Conversas."],
  ["Mostrar na barra do Inbox", "Mostrar na barra da conversa"],
  ["Desmarcado, a resposta sai da barra do Inbox e continua no atalho /.", "Desmarcado, a resposta sai da barra da conversa e continua no atalho /."],
  ["Respostas rápidas: o texto cai no campo editável do Inbox; a imagem e o áudio entram na fila de anexos, com prévia, e você revisa antes de enviar.", "Respostas rápidas: o texto cai no campo de escrever da conversa; a imagem e o áudio entram na fila de anexos, com prévia, e você revisa antes de enviar."],
  ["O áudio fica na biblioteca e entra no Inbox na fila de anexos, como o `/`.", "O áudio fica na biblioteca e entra na conversa pela fila de anexos, como o `/`."],
  ["As mensagens continuam chegando ao Inbox, e sua equipe pode responder manualmente. Os testes são mensagens reais no WhatsApp, com os custos normais de uso.", "As mensagens continuam chegando em Conversas, e sua equipe pode responder à mão. Os testes são mensagens reais no WhatsApp, com os custos normais de uso."],
  ["Quando entrar um contato novo (webhook)", "Quando chegar um contato pelo formulário"],
  ["Quando um lead mudar de etapa", "Quando um negócio mudar de etapa"],
  ["Quando um lead encerrado for reaberto", "Quando um negócio encerrado for reaberto"],
  ["Quando o responsável do lead mudar", "Quando o responsável do negócio mudar"],
  ["Quando um lead ganhar uma tag", "Quando um negócio ganhar uma etiqueta"],
  ["Quando um lead ficar N dias na mesma etapa", "Quando um negócio ficar N dias na mesma etapa"],
  ["Criar/mover lead no funil", "Criar ou mover o negócio no funil"],
  ["Criar/mover lead", "Criar ou mover negócio"],
  ["Avisar outro sistema (webhook)", "Avisar outro sistema"],
  ["Disparado por uma automação em Webhooks", "Disparado por uma automação"],
  ["Leads recebidos", "Contatos recebidos"],
  ["Título do lead", "Título do negócio"],
  ["Contato do lead", "Contato do negócio"],
  ["Nome do lead", "Nome do contato"],
  ["Tags do lead", "Etiquetas do negócio"],
  ["Ver o lead no funil", "Ver o negócio no funil"],
  ["Cadastrar como campo do lead", "Cadastrar como campo do negócio"],
  ["Campo cadastrado. Ele já aparece no card do lead e pode ser usado nas mensagens.", "Campo cadastrado. Ele já aparece no cartão do negócio e pode ser usado nas mensagens."],
  ["Funcionou! Um lead de teste entrou no seu funil.", "Funcionou! Um negócio de teste entrou no seu funil."],
  ["Cada envio para o endereço abaixo vira um lead no seu funil, automaticamente.", "Cada envio para o endereço abaixo vira um negócio no seu funil, sozinho."],
  ["3. Cole no seu site — cada envio vira um lead aqui dentro.", "3. Cole no seu site. Cada envio vira um negócio aqui dentro."],
  ["Autorizar IA para leads deste formulário", "Deixar a IA atender quem vem deste formulário"],
  ["Cada lead vai para a próxima pessoa da fila, nesta ordem. Quem está pausado é pulado sem sair da fila.", "Cada negócio vai para a próxima pessoa da fila, nesta ordem. Quem está pausado é pulado sem sair da fila."],
  ["Lead criado", "Negócio criado"],
  ["Cancelar se o lead responder", "Cancelar se o cliente responder"],
  ["Tags para gravar no lead", "Etiquetas para gravar no negócio"],
  ["Separe por vírgula. Tags que o lead já tem são mantidas e nada é apagado.", "Separe por vírgula. As etiquetas que o negócio já tem continuam e nada é apagado."],
  ["O lead não receberá mais mensagens deste fluxo. Diferente de pausar, isto não pode ser desfeito.", "O cliente não vai receber mais mensagens deste fluxo. Diferente de pausar, isto não pode ser desfeito."],
  ["O lead não receberá mais mensagens deste fluxo. Essa ação não pode ser desfeita.", "O cliente não vai receber mais mensagens deste fluxo. Isso não pode ser desfeito."],
  ["a pessoa da tarefa não é desta conta; a tarefa vai para o dono do lead.", "a pessoa da tarefa não é desta conta; a tarefa vai para o dono do negócio."],
  ["Fluxos automáticos de reengajamento — silêncio, etapa, webhook ou resposta do contato, sem intervenção em cada mensagem.", "Retomam sozinhos a conversa que esfriou: por silêncio, por etapa, por automação ou pela resposta do cliente, sem você mexer em cada mensagem."],
  ["Gestão de membros, roles e atendimento do tenant.", "Quem trabalha aqui, com qual papel e como atende."],
  ["perderá acesso ao tenant. Esta ação pode ser desfeita reconvidando o membro.", "vai perder o acesso à empresa. Para desfazer, é só convidar de novo."],
  ["Audit Log", "Histórico de ações"],
  ["Dashboard", "Painel"],
  ["Tenants", "Empresas"],
  ["Audit", "Auditoria"],
  ["Incidents", "Incidentes"],
  ["Usage", "Uso"],
  ["Users", "Usuários"],
  ["Platform Admins", "Administradores"],
  ["Novo tenant", "Nova empresa"],
  ["Tenant criado com sucesso!", "Empresa criada."],
  ["Erro ao criar tenant:", "Erro ao criar a empresa:"],
  ["Erro inesperado ao criar tenant", "Erro inesperado ao criar a empresa"],
  ["Reativar tenant", "Reativar empresa"],
  ["Suspender tenant", "Suspender empresa"],
  ["Excluir tenant", "Excluir empresa"],
  ["Nenhum tenant encontrado", "Nenhuma empresa encontrada"],
  ["Ver tenant", "Ver empresa"],
  ["Filtrar por tenant", "Filtrar por empresa"],
  ["Visão cross-tenant — atualiza a cada 30 segundos.", "Todas as empresas. Atualiza a cada 30 segundos."],
  ["Consumo de mensagens, conversas e AI por tenant", "Consumo de mensagens, conversas e IA por empresa"],
  ["Não foi possível carregar os dados do tenant. Tente recarregar a página.", "Não foi possível carregar os dados da empresa. Tente recarregar a página."],
  ["Não foi possível carregar o status de saúde do tenant. Tente recarregar a página.", "Não foi possível carregar a saúde da empresa. Tente recarregar a página."],
  ["Não foi possível carregar o agente do tenant. Tente recarregar a página.", "Não foi possível carregar o agente da empresa. Tente recarregar a página."],
  ["Nenhuma empresa paga ainda. Atribua um plano no painel da empresa, em Tenants.", "Nenhuma empresa paga ainda. Atribua um plano no painel da empresa, em Empresas."],
  ["Anonimização tenant", "Anonimizar empresa"],
  ["LGPD — Cross-tenant", "LGPD de todas as empresas"],
  ["LGPD Cross-tenant", "LGPD de todas as empresas"],
  ["Somente leitura — aprovação é feita pelo operador no contexto do tenant.", "Só leitura. Quem aprova é a própria empresa, dentro do sistema dela."],
];

function fontes(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return fontes(caminho);
    return /\.(ts|tsx)$/.test(nome) && !/\.test\.tsx?$/.test(nome) ? [caminho] : [];
  });
}

describe("o vocabulário novo é o texto original (2.3)", () => {
  it("lista as 89 frases (guarda de vacuidade)", () => {
    expect(TROCADAS).toHaveLength(89);
  });

  it("a frase antiga não é chave do dicionário", () => {
    const sobrando = TROCADAS.filter(([antiga]) => antiga in DICIONARIO).map(([antiga]) => antiga);
    expect(sobrando).toEqual([]);
  });

  it("a frase de hoje tem espanhol no dicionário", () => {
    const semEspanhol = TROCADAS.filter(([, hoje]) => !DICIONARIO[hoje]?.es).map(([, hoje]) => hoje);
    expect(semEspanhol).toEqual([]);
    expect(traduzir("Novo negócio", "es")).toBe("Nuevo negocio");
  });

  it("nenhum t() pede a frase antiga", () => {
    const codigo = ["app", "components", "lib", "hooks"]
      .flatMap((p) => fontes(join(process.cwd(), p)))
      .map((c) => readFileSync(c, "utf8"))
      .join("\n");
    const pedidas = TROCADAS.filter(([antiga]) => {
      const literal = JSON.stringify(antiga).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\b(t|traduzir)\\(\\s*${literal}`).test(codigo);
    }).map(([antiga]) => antiga);
    expect(pedidas).toEqual([]);
  });
});
