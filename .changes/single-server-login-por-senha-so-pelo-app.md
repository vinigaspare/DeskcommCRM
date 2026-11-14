---
impacto: nada_mudou
secao: corrigido
titulo: No Supabase na própria VPS, o login por senha entra só pela tela do CRM
---
Na instalação com o Supabase no mesmo servidor, o CRM passa a falar com o serviço de login pela rede interna, e o endereço público deixa de aceitar o pedido de e-mail e senha feito direto a esse serviço. Entrar pela tela continua igual, com o mesmo limite de tentativas. Renovar a sessão, entrar com Google, o link de recuperação e a verificação em duas etapas seguem funcionando. A atualização ajusta tudo sozinha, sem editar arquivo. Quem usa o Supabase na nuvem não muda nada: ali vale o limite por endereço que a própria Supabase aplica.
