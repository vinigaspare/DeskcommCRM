# n8n-nodes-nautilus

Nodes do n8n para o Nautilus CRM.

## O que tem

**Nautilus CRM** (ação)

| Recurso | Operação | Rota |
|---|---|---|
| Contato | Listar | `GET /api/v1/contacts` |
| Conversa | Abrir com contato | `POST /api/v1/conversations/open-with-contact` |
| Mensagem | Enviar | `POST /api/v1/messages` |
| Negócio | Atualizar | `PATCH /api/v1/leads/{id}` |
| Captação | Captar lead | `POST /api/v1/webhooks/in/{token}` |

**Nautilus CRM Trigger**: recebe o aviso da ação "Avisar outro sistema (webhook)" das automações. Com o segredo da ação preenchido, só passa o que o CRM assinou nos últimos 5 minutos.

A especificação completa da API fica em `https://<seu-crm>/api/v1/openapi.json`.

## Credencial

1. No CRM, crie um token em Configurações › API Tokens (`/app/settings/api-tokens`), com `mcp:read` e `mcp:write`.
2. No n8n, crie a credencial "Nautilus CRM" com o endereço do CRM e o token.

O teste da credencial lista um contato e não muda nada.

## Instalar num n8n próprio

```bash
npm install --ignore-scripts
npm run build
```

Copie a pasta para `~/.n8n/custom/n8n-nodes-nautilus` (ou instale o pacote pelo `npm pack`) e reinicie o n8n.

## Cuidados

- Conversa nova no WhatsApp começa pelo cliente. O CRM não inicia conversa fria por número novo.
- Use a chave de idempotência ao mandar mensagem num fluxo que pode repetir.
