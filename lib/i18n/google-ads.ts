/**
 * Textos da tela de Google Ads (Nautilus 6.9), em arquivo próprio como os dos
 * outros passos: a chave é o texto em português e só o espanhol tem linha.
 * Entra no `DICIONARIO` por espalhamento.
 *
 * Inclui as frases que a tela passa ao `t()` por variável (as de cada código
 * de falha e os tipos de campanha), que a cerca de espanhol não enxerga.
 */
export const TEXTOS_GOOGLE_ADS = {
  "Custo, cliques e conversões das campanhas do Google Ads da empresa.": {
    es: "Costo, clics y conversiones de las campañas de Google Ads de la empresa.",
  },
  "O desempenho das campanhas do Google que trazem gente para cá. Os números vêm do Google no momento em que você clica em Atualizar, e nada fica guardado aqui.": {
    es: "El rendimiento de las campañas de Google que traen gente aquí. Los números vienen de Google en el momento en que haces clic en Actualizar, y nada se guarda aquí.",
  },
  "Ver as campanhas da Meta": { es: "Ver las campañas de Meta" },
  "Ver as campanhas do Google": { es: "Ver las campañas de Google" },
  "Campanhas na Meta": { es: "Campañas en Meta" },
  "Campanhas no Google": { es: "Campañas en Google" },
  "Esta instalação ainda não lê o Google Ads.": { es: "Esta instalación todavía no lee Google Ads." },
  "Quem mantém o servidor precisa preencher as credenciais do Google Ads no arquivo de configuração e reiniciar o sistema. Falta:": {
    es: "Quien mantiene el servidor debe completar las credenciales de Google Ads en el archivo de configuración y reiniciar el sistema. Falta:",
  },
  "Nenhuma conta do Google Ads conectada.": { es: "Ninguna cuenta de Google Ads conectada." },
  "Conecte o Google e informe o Customer ID em Configurações › Conversões. A mesma autorização serve para ler as campanhas e para mandar as conversões.": {
    es: "Conecta Google e informa el Customer ID en Configuración › Conversiones. La misma autorización sirve para leer las campañas y para enviar las conversiones.",
  },
  "Peça a quem administra a organização para conectar o Google em Configurações › Conversões.": {
    es: "Pide a quien administra la organización que conecte Google en Configuración › Conversiones.",
  },
  "Conectar o Google": { es: "Conectar Google" },
  "Abrir Configurações › Conversões": { es: "Abrir Configuración › Conversiones" },
  "Nenhuma campanha neste período. Ou a conta ainda não tem campanhas, ou elas não veicularam nas datas escolhidas.": {
    es: "Ninguna campaña en este período. O la cuenta todavía no tiene campañas, o no se publicaron en las fechas elegidas.",
  },
  "CPC médio": { es: "CPC medio" },
  "Custo por conversão": { es: "Costo por conversión" },
  "Valor das conversões": { es: "Valor de las conversiones" },
  "Esta instalação ainda não pode ler o Google Ads: falta o developer token aprovado. Isso é configuração do servidor.": {
    es: "Esta instalación todavía no puede leer Google Ads: falta el developer token aprobado. Es configuración del servidor.",
  },
  "A autorização do Google não inclui a leitura do Google Ads. Reconecte o Google em Configurações › Conversões.": {
    es: "La autorización de Google no incluye la lectura de Google Ads. Vuelve a conectar Google en Configuración › Conversiones.",
  },
  "O Google recusou o acesso a esta conta. Confira o Customer ID, a conta de gerente e se o login autorizado tem acesso a ela.": {
    es: "Google rechazó el acceso a esta cuenta. Revisa el Customer ID, la cuenta de administrador y si el inicio de sesión autorizado tiene acceso a ella.",
  },
  "O Google recusou a consulta.": { es: "Google rechazó la consulta." },
  "A chave de criptografia da instalação não está disponível, então a autorização guardada não pode ser lida. Isso é configuração do servidor.": {
    es: "La clave de cifrado de la instalación no está disponible, así que la autorización guardada no se puede leer. Es configuración del servidor.",
  },
  "Não consegui falar com o Google agora. Tente atualizar em instantes.": {
    es: "No pude comunicarme con Google ahora. Intenta actualizar en unos instantes.",
  },
  "Pesquisa": { es: "Búsqueda" },
  "Inteligente": { es: "Inteligente" },
  "Serviços locais": { es: "Servicios locales" },
} as const;
