-- manifest: O arquivo de webhooks deixa de guardar a assinatura da Nuvemshop (coluna signature_header e cabeçalho x-linkedstore-hmac-sha256 dentro de headers): corpo e assinatura lado a lado formavam um par que continuava valendo, porque o HMAC cobre só o corpo e a chave do app não expira. O código já não grava; isto limpa o que ficou. Idempotente.
-- ---- arquivo da Nuvemshop sem assinatura (migration 9948) ----
--
-- As rotas de webhook da Nuvemshop conferem a assinatura na chegada e guardam o
-- resultado em `valid_signature`. Ninguém relê o cabeçalho depois, então tirá-lo
-- do arquivo não muda o que o produto faz. A atualização roda de novo a cada
-- aplicação do baseline e só toca linha que ainda tem a assinatura.
update public.webhook_events_log
   set signature_header = null,
       headers = case
                   when jsonb_typeof(headers) = 'object'
                     then headers - 'x-linkedstore-hmac-sha256' - 'X-Linkedstore-Hmac-Sha256'
                   else headers
                 end
 where provider = 'nuvemshop'
   and (signature_header is not null
        or (jsonb_typeof(headers) = 'object'
            and (headers ? 'x-linkedstore-hmac-sha256' or headers ? 'X-Linkedstore-Hmac-Sha256')));
-- ---- fim: arquivo da Nuvemshop sem assinatura (migration 9948) ----
