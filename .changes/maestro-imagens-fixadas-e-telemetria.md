---
impacto: exige_acao
secao: alterado
titulo: Instalação pelo script Maestro exige imagens fixadas e nasce sem telemetria
---
O script `maestro/subir.sh` só sobe as imagens do próprio fork, fixadas pela versão do commit, pelo digest ou pelo identificador de uma imagem carregada. Sem a imagem informada, com imagem de outro registro ou com tag que muda sozinha (`latest`, `stable`, `main`), o script para antes de mexer no `.env`. A imagem do agente de voz segue a mesma regra quando é informada. Sem escolha de telemetria, o `.env` passa a sair com `SENTRY_DSN='off'`, e o servidor deixa de mandar relatórios de erro a um serviço que ninguém escolheu. Um DSN próprio no `.env.maestro` ou no `.env` anterior continua valendo.

O workflow que publica as imagens passa a mostrar o digest de cada uma no resumo da execução.

## Requer atenção
Antes de rodar o `subir.sh` de novo, confira se o `.env.maestro` tem `APP_IMAGE`, `WORKER_IMAGE` e `SCHEDULER_IMAGE` apontando para `ghcr.io/vinigaspare/nautilus-*` com a versão do commit ou o digest. Depois de rodar, recrie app e worker para a telemetria desligada valer.
