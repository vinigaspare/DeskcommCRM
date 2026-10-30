import type { IDataObject, INodeType, INodeTypeDescription, IWebhookFunctions, IWebhookResponseData } from "n8n-workflow";
import { assinaturaConfere } from "./assinatura";

/**
 * Recebe o aviso da ação "Avisar outro sistema (webhook)" das automações do CRM.
 * Copie a URL de produção deste node para a ação no CRM e cole o segredo dela
 * aqui: com segredo, só passa o que o CRM assinou nos últimos 5 minutos
 * (X-Webhook-Signature, como em docs/integracao/webhooks-de-saida.md).
 */
export class NautilusTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: "Nautilus CRM Trigger",
    name: "nautilusTrigger",
    icon: "file:nautilus.svg",
    group: ["trigger"],
    version: 1,
    description: "Dispara com o aviso das automações do Nautilus CRM",
    defaults: { name: "Nautilus CRM Trigger" },
    inputs: [],
    outputs: ["main"],
    webhooks: [{ name: "default", httpMethod: "POST", responseMode: "onReceived", path: "nautilus" }],
    properties: [
      {
        displayName: "Segredo da ação",
        name: "segredo",
        type: "string",
        typeOptions: { password: true },
        default: "",
        description: "O segredo da ação de webhook da automação. Vazio aceita sem conferir a assinatura",
      },
      {
        displayName: "Só estes eventos",
        name: "eventos",
        type: "string",
        default: "",
        placeholder: "lead.created, lead.stage_changed",
        description: "Separados por vírgula. Vazio aceita todos",
      },
    ],
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const req = this.getRequestObject();
    const corpo = this.getBodyData() as IDataObject;
    const segredo = this.getNodeParameter("segredo", "") as string;
    if (segredo) {
      const bruto = (req as unknown as { rawBody?: Buffer }).rawBody?.toString("utf8") ?? JSON.stringify(corpo);
      const confere = assinaturaConfere({
        cabecalho: String(req.headers["x-webhook-signature"] ?? ""),
        entrega: String(req.headers["x-webhook-delivery"] ?? ""),
        corpoCru: bruto,
        segredo,
        agoraEmSegundos: Math.floor(Date.now() / 1000),
      });
      if (!confere) {
        this.getResponseObject().status(401).json({ erro: "assinatura inválida" });
        return { noWebhookResponse: true };
      }
    }
    const filtro = (this.getNodeParameter("eventos", "") as string)
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
    // Evento fora do filtro: responde 200 (o CRM não precisa reenviar) sem abrir execução.
    if (filtro.length && !filtro.includes(String(corpo.event ?? ""))) {
      return { webhookResponse: { ignorado: true, motivo: "evento fora do filtro" } };
    }
    return { workflowData: [this.helpers.returnJsonArray([corpo])] };
  }
}

