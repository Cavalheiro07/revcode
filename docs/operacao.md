# Operação do RevCode

Guia de uso do sistema rodando: roteiro de teste, revisão dos desafios gerados pela IA, tokens e problemas comuns.
Como subir o sistema está no [README](../README.md#como-rodar).

## Testar tudo (roteiro para o grupo)

Com o sistema no ar e o `docker compose -f docker-compose.local.yml logs -f ia` mostrando `RevCode API 1.0 [real]`:

1. Entre em http://localhost:5173 como `demo@revcode.dev` / `demo12345`, resolva o desafio de hoje e veja a correção
   (linhas, explicações e versão limpa).
2. Saia e entre como `admin@revcode.dev` / `admin12345`. Em **Admin → Gerar com IA**, o estado dos 3 modelos deve
   estar `ok`. Peça **1** desafio: em CPU leva de 5 a 30 minutos (num Linux de 4 núcleos, 13 tentativas e 20 minutos), porque o auditor descarta boa parte das tentativas
   (o painel mostra quantas tentativas já foram feitas).
3. Em **Revisar um a um**, confira o contexto, o código com as linhas marcadas, o gabarito e a versão limpa. Importe
   (vira rascunho) ou rejeite com um motivo.
4. Abra o rascunho importado (link na própria revisão ou em **Admin → Desafios**), publique-o e agende-o em
   **Admin → Calendário**.

Sem memória para os modelos, faça o mesmo com `IA_MODO=teste` (comando no [README](../README.md#como-rodar); o passo 2 devolve desafios
prontos na hora).

Cada pessoa que roda o projeto tem o **próprio banco e a própria fila** (volumes do Docker na máquina dela): o que
um colega gera, importa ou publica não aparece para os outros. Um servidor compartilhado ainda não existe.

### O que conferir antes de importar

O auditor descarta sozinho o desafio que muda o comportamento do código, que tem problema fora do gabarito ou um
gabarito com dúvida. Mesmo assim, a revisão humana é obrigatória, porque há coisas que ele ainda não pega:

| Confira | Exemplo | O que fazer |
|---|---|---|
| A função altera um argumento recebido (efeito colateral) sem isso estar no gabarito | `matrix[i][j] += ...` numa lista que veio como parâmetro | Rejeitar: quem marcar "Efeito colateral" perderia pontos |
| O enunciado bate com os exemplos | O aviso "The examples were corrected by the solutions' consensus" aparece quando o gerador trocou saídas inventadas pela IA 1 | Conferir as contas dos exemplos |
| A versão limpa está realmente limpa | Variável chamada `sum` ou `list` (esconde a função do Python) | Rejeitar ou corrigir no rascunho antes de publicar |
| A linha marcada é onde o jogador vai procurar | "Retorno inconsistente" aparece na linha do `def`, onde o ruff aponta | Aceitável; vale saber ao revisar |

Um bloco de código comentado com mais de 3 linhas descarta o desafio automaticamente (ele costuma entregar a
solução), e um bloco menor entra inteiro no gabarito.

### O que já foi testado e o que falta

| Etapa | Situação |
|---|---|
| Baixar os modelos do Kaggle, sem login | Testado no Windows e num Linux: os arquivos baixados são idênticos aos treinados, e um download interrompido continua de onde parou |
| Gerar com os modelos reais | Testado fora do Docker no Windows (em 20/10/2026, 2 desafios aprovados em 34 tentativas; os que saíram levaram cerca de 3 minutos cada) e num Linux com os mesmos passos do contêiner (1 desafio em 20 minutos) |
| Revisar, importar e publicar pela tela | Testado no Windows, em desktop e celular |
| Reiniciar o serviço das IAs com os modelos já baixados | Testado num Linux: sobe em segundos, sem baixar de novo |
| `docker compose up` de ponta a ponta | Testado num Linux com Docker (GitHub Actions, 20/10/2026): construir as imagens e subir tudo levou ~1,5 min; baixar e carregar os modelos, ~1 min; gerar 1 desafio pela API do backend, 26 min (a primeira rodada de 20 tentativas não aprovou nenhum, a segunda aprovou em 5); importar funcionou; reiniciar a IA levou 15 s, sem baixar de novo |
| `docker compose up` no Windows (Docker Desktop) | Testado em 30/11/2026 no modo de teste, a partir de um clone limpo: login, desafio, envio, geração e importação. Os modelos reais no Docker Desktop ainda não foram testados |

Às vezes um pedido de 1 desafio termina sem nenhum: o gerador desiste depois de 20 tentativas, e só cerca de 1 em
cada 14 tentativas passa no auditor. Basta pedir de novo.

## Tokens e logins

**Para testar na sua máquina, você não precisa criar nenhum token.** O compose da raiz já traz os valores de teste, e os
modelos são baixados sem login. A tabela diz quem precisa de cada um; os passos para gerar vêm logo abaixo.

| O quê | Quem precisa | Para quê |
|---|---|---|
| `JWT_SECRET` (`backend/.env`) | só em produção | assina os logins da API. O valor do `.env.example` serve para testar |
| `ADMIN_PASSWORD` (`backend/.env`) | só em produção | senha do admin criado pelo seed |
| `IA_ADMIN_TOKEN` (`backend/.env`) | só se o serviço das IAs rodar fora do Docker | protege as rotas de administração do serviço das IAs. Dentro do Docker ele não fica exposto |
| Login no Kaggle | só quem publica ou troca os modelos | enviar uma versão nova do dataset `revcode-modelos` |
| Login no Hugging Face | opcional | só para publicar uma cópia dos modelos lá |
| GitHub CLI (`gh`) | opcional | abrir PRs pelo terminal; pelo site funciona do mesmo jeito |

Nenhum token vai para o repositório: o `backend/.env` está no `.gitignore`, e os logins do Kaggle, do Hugging Face e
do GitHub ficam salvos só na máquina de cada um.

### `JWT_SECRET`, `ADMIN_PASSWORD` e `IA_ADMIN_TOKEN` (produção)

Gere um valor aleatório para cada um (Node já é pré-requisito):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Cole o resultado no `backend/.env` (`JWT_SECRET=...`; o mínimo é de 16 caracteres) e rode `docker compose -f docker-compose.local.yml up -d` de
novo. Trocar o `JWT_SECRET` desloga todo mundo. Para o `ADMIN_PASSWORD` valer, troque-o **antes** de rodar o seed. Se
você subir o serviço das IAs fora do Docker com `--token <valor>`, use o mesmo valor em `IA_ADMIN_TOKEN`.

### Kaggle (só para trocar os modelos)

1. Crie uma conta em https://www.kaggle.com e peça ao dono do dataset
   [`gustavocavalheiro07/revcode-modelos`](https://www.kaggle.com/datasets/gustavocavalheiro07/revcode-modelos) para
   te adicionar como colaborador com permissão de edição (*Settings → Sharing* do dataset).
2. Em https://www.kaggle.com/settings, na seção **API**, clique em **Create New Token**. Ele baixa um `kaggle.json`.
3. Mova o arquivo para `~/.kaggle/kaggle.json` (no Windows, `C:\Users\<você>\.kaggle\kaggle.json`).
4. Instale o CLI (`pip install kaggle`) e siga [ia/README.md](../ia/README.md#onde-ficam-os-modelos) para enviar a
   versão nova.

### Hugging Face (opcional)

Só se quiser publicar uma cópia dos modelos lá. Crie um token do tipo **Write** em
https://huggingface.co/settings/tokens, rode `pip install huggingface_hub` e depois `hf auth login`, que pede o token.
Para os contêineres baixarem dessa cópia, ponha `IA_MODELOS_REPO=hf:usuario/nome` no `backend/.env`.

### GitHub CLI (opcional)

Instale de https://cli.github.com e rode `gh auth login`. Escolha *GitHub.com → HTTPS → Login with a web browser* e
digite no navegador o código que aparece no terminal.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `docker compose` falha com erro de conexão | O Docker Desktop não está aberto |
| A porta 3333, 5173 ou 55432 já está em uso | Outro processo está usando a porta. Feche-o; a do PostgreSQL muda com a variável `DB_PORT` |
| `curl` logo depois do `up` não responde | A API ainda está aplicando as migrations. Espere alguns segundos ou veja `docker compose -f docker-compose.local.yml logs api` |
| `npm test` falha por banco inexistente | Falta o `revcode_test`. Suba o banco: `docker compose -f backend/docker-compose.yml up -d db` |
| O frontend mostra "Não foi possível falar com o servidor" | A API não está no ar. Veja `docker compose -f docker-compose.local.yml logs api` |
| "Hoje" aparece sem desafio | Acabaram os desafios publicados. Cadastre, importe ou gere mais e publique |
| "Gerar com IA" diz que o gerador está fora do ar | O contêiner `ia` ainda está baixando ou carregando os modelos (veja `docker compose -f docker-compose.local.yml logs -f ia`) ou ficou sem memória |
| `docker compose -f docker-compose.local.yml logs ia` mostra `o download não completou` ou erro de conexão | Internet instável ou bloqueada (rede da faculdade às vezes bloqueia). Rode `docker compose -f docker-compose.local.yml up -d` de novo: o download continua de onde parou |
| O contêiner `ia` reinicia sozinho ou é encerrado (`Killed`, código 137) | Falta memória: no Docker Desktop, *Settings → Resources → Memory* com pelo menos 6 GB, ou use `IA_MODO=teste` |
| "Gerar com IA" mostra erro de token (`IA_TOKEN_INVALID`) | O serviço das IAs foi subido à parte com outro `--token`. Use o mesmo valor em `IA_ADMIN_TOKEN` no `backend/.env` |
