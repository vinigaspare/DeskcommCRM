import type { IAuthenticateGeneric, ICredentialTestRequest, ICredentialType, INodeProperties } from "n8n-workflow";

/** O endereço do CRM e o token de servidor (dsk_…) criado em Configurações › API Tokens. */
export class NautilusApi implements ICredentialType {
  name = "nautilusApi";
  displayName = "Nautilus CRM";
  documentationUrl = "https://github.com/vinigaspare/crm-whatsapp-saas";
  properties: INodeProperties[] = [
    {
      displayName: "Endereço do CRM",
      name: "baseUrl",
      type: "string",
      default: "",
      placeholder: "https://crm.suaempresa.com.br",
      required: true,
    },
    {
      displayName: "Token de API",
      name: "token",
      type: "string",
      typeOptions: { password: true },
      default: "",
      placeholder: "dsk_…",
      required: true,
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: { headers: { Authorization: "=Bearer {{$credentials.token}}" } },
  };

  // Lista um contato só: prova o endereço e o token sem mudar nada no CRM.
  test: ICredentialTestRequest = {
    request: { baseURL: "={{$credentials.baseUrl.replace(/\\/$/, '')}}", url: "/api/v1/contacts", qs: { limit: 1 } },
  };
}
