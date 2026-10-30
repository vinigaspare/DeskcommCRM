import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestOptions,
  INodeExecutionData,
  INodeProperties,
  INodeType,
  INodeTypeDescription,
} from "n8n-workflow";
import { NodeOperationError } from "n8n-workflow";

import { montarRequisicao, type Recurso } from "./requisicoes";

const quando = (recurso: Recurso, operacao: string) => ({ show: { recurso: [recurso], operacao: [operacao] } });

const campos: INodeProperties[] = [
  // Contato › Listar
  { displayName: "Busca", name: "busca", type: "string", default: "", description: "Nome, e-mail ou telefone", displayOptions: quando("contato", "listar") },
  { displayName: "Etiqueta", name: "etiqueta", type: "string", default: "", displayOptions: quando("contato", "listar") },
  { displayName: "Quantos", name: "limite", type: "number", default: 25, typeOptions: { minValue: 1, maxValue: 100 }, displayOptions: quando("contato", "listar") },
  // Conversa › Abrir
  { displayName: "ID do contato", name: "contatoId", type: "string", default: "", description: "Use o ID ou o telefone", displayOptions: quando("conversa", "abrir") },
  { displayName: "Telefone", name: "telefone", type: "string", default: "", placeholder: "5511999998888", displayOptions: quando("conversa", "abrir") },
  { displayName: "Nome", name: "nome", type: "string", default: "", description: "Usado se o contato ainda não existe", displayOptions: quando("conversa", "abrir") },
  { displayName: "ID do canal", name: "canalId", type: "string", default: "", description: "Vazio usa o canal padrão da empresa", displayOptions: quando("conversa", "abrir") },
  // Mensagem › Enviar
  {
    displayName: "ID da conversa",
    name: "conversaId",
    type: "string",
    default: "",
    required: true,
    description: "Depois de \"Abrir com contato\", use {{ $json.conversation_id }}",
    displayOptions: quando("mensagem", "enviar"),
  },
  { displayName: "Texto", name: "texto", type: "string", typeOptions: { rows: 4 }, default: "", required: true, displayOptions: quando("mensagem", "enviar") },
  {
    displayName: "Chave de idempotência",
    name: "chaveDeIdempotencia",
    type: "string",
    default: "",
    description: "Um UUID por mensagem. Repetir a execução com a mesma chave não manda de novo",
    displayOptions: quando("mensagem", "enviar"),
  },
  // Negócio › Atualizar
  { displayName: "ID do negócio", name: "negocioId", type: "string", default: "", required: true, displayOptions: quando("negocio", "atualizar") },
  { displayName: "Título", name: "titulo", type: "string", default: "", displayOptions: quando("negocio", "atualizar") },
  { displayName: "Valor (R$)", name: "valor", type: "string", default: "", placeholder: "1.500,90", displayOptions: quando("negocio", "atualizar") },
  { displayName: "Etiquetas", name: "etiquetas", type: "string", default: "", description: "Separadas por vírgula. Substituem as atuais", displayOptions: quando("negocio", "atualizar") },
  // Captação
  { displayName: "Token do webhook de entrada", name: "tokenDoWebhook", type: "string", typeOptions: { password: true }, default: "", required: true, displayOptions: quando("captacao", "captar") },
  { displayName: "Nome", name: "nome", type: "string", default: "", displayOptions: quando("captacao", "captar") },
  { displayName: "Telefone", name: "telefone", type: "string", default: "", displayOptions: quando("captacao", "captar") },
  { displayName: "E-mail", name: "email", type: "string", default: "", displayOptions: quando("captacao", "captar") },
  {
    displayName: "Campos extras (JSON)",
    name: "camposExtras",
    type: "json",
    default: "{}",
    displayOptions: { show: { recurso: ["negocio", "captacao"] } },
  },
];

export class Nautilus implements INodeType {
  description: INodeTypeDescription = {
    displayName: "Nautilus CRM",
    name: "nautilus",
    icon: "file:nautilus.svg",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["recurso"] + " · " + $parameter["operacao"]}}',
    description: "Contatos, conversas, mensagens e negócios do Nautilus CRM",
    defaults: { name: "Nautilus CRM" },
    inputs: ["main"],
    outputs: ["main"],
    credentials: [{ name: "nautilusApi", required: true }],
    properties: [
      {
        displayName: "Recurso",
        name: "recurso",
        type: "options",
        noDataExpression: true,
        default: "mensagem",
        options: [
          { name: "Contato", value: "contato" },
          { name: "Conversa", value: "conversa" },
          { name: "Mensagem", value: "mensagem" },
          { name: "Negócio", value: "negocio" },
          { name: "Captação (webhook de entrada)", value: "captacao" },
        ],
      },
      { displayName: "Operação", name: "operacao", type: "options", noDataExpression: true, default: "listar", displayOptions: { show: { recurso: ["contato"] } }, options: [{ name: "Listar", value: "listar", action: "Listar contatos" }] },
      { displayName: "Operação", name: "operacao", type: "options", noDataExpression: true, default: "abrir", displayOptions: { show: { recurso: ["conversa"] } }, options: [{ name: "Abrir com contato", value: "abrir", action: "Abrir conversa com um contato" }] },
      { displayName: "Operação", name: "operacao", type: "options", noDataExpression: true, default: "enviar", displayOptions: { show: { recurso: ["mensagem"] } }, options: [{ name: "Enviar", value: "enviar", action: "Enviar mensagem" }] },
      { displayName: "Operação", name: "operacao", type: "options", noDataExpression: true, default: "atualizar", displayOptions: { show: { recurso: ["negocio"] } }, options: [{ name: "Atualizar", value: "atualizar", action: "Atualizar negócio" }] },
      { displayName: "Operação", name: "operacao", type: "options", noDataExpression: true, default: "captar", displayOptions: { show: { recurso: ["captacao"] } }, options: [{ name: "Captar lead", value: "captar", action: "Captar lead pelo webhook de entrada" }] },
      ...campos,
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const itens = this.getInputData();
    const credenciais = await this.getCredentials("nautilusApi");
    const base = String(credenciais.baseUrl ?? "").replace(/\/$/, "");
    const saida: INodeExecutionData[] = [];

    for (let i = 0; i < itens.length; i++) {
      try {
        const recurso = this.getNodeParameter("recurso", i) as Recurso;
        const operacao = this.getNodeParameter("operacao", i) as string;
        const nomes = campos
          .filter((c) => c.displayOptions?.show?.recurso?.includes(recurso))
          .map((c) => c.name);
        const parametros: IDataObject = {};
        for (const nome of new Set(nomes)) parametros[nome] = this.getNodeParameter(nome, i, "") as IDataObject[string];
        const r = montarRequisicao(recurso, operacao, parametros);
        const opcoes: IHttpRequestOptions = {
          method: r.method,
          url: `${base}${r.url}`,
          qs: r.qs,
          body: r.body,
          headers: r.headers,
          json: true,
          // O erro da API vem no corpo ({ error: { code, message, details } });
          // sem isto o n8n só diria "Your request is invalid".
          ignoreHttpStatusErrors: true,
          returnFullResponse: true,
        };
        const completa = (r.semToken
          ? await this.helpers.httpRequest(opcoes)
          : await this.helpers.httpRequestWithAuthentication.call(this, "nautilusApi", opcoes)) as {
          statusCode: number;
          body: IDataObject;
        };
        const resposta = completa.body ?? {};
        if (completa.statusCode >= 400) {
          const erro = (resposta.error ?? {}) as IDataObject;
          const detalhes = erro.details ? ` ${JSON.stringify(erro.details)}` : "";
          throw new Error(`${completa.statusCode} ${String(erro.code ?? "erro")}: ${String(erro.message ?? "o CRM recusou")}${detalhes}`);
        }
        const dados = (resposta?.data ?? resposta) as IDataObject | IDataObject[];
        for (const d of Array.isArray(dados) ? dados : [dados]) saida.push({ json: d, pairedItem: { item: i } });
      } catch (erro) {
        if (this.continueOnFail()) {
          saida.push({ json: { erro: (erro as Error).message }, pairedItem: { item: i } });
          continue;
        }
        throw new NodeOperationError(this.getNode(), erro as Error, { itemIndex: i });
      }
    }
    return [saida];
  }
}
