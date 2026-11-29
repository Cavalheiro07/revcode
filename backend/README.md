# RevCode: backend

API REST em Node 22 + Fastify 5 + Prisma + Postgres 16.

Os desafios entram pelo seed, pelas rotas de admin ou pelo **gerador de IA** (`/admin/ia/*`, ver abaixo), sempre no formato de gabarito do dataset 3 (linha, categoria, regra, explicação).

## Preferências (MongoDB)

Tema (`light`, `dark`, `system`) e plano premium de cada usuário ficam no MongoDB (`MONGO_URL`, `MONGO_DB`), numa coleção `preferences` com um documento por usuário (`_id` = id do usuário). Sem `MONGO_URL`, a API usa um armazenamento em memória (some ao reiniciar) e avisa no log. Rotas:

| Rota                                         | O que faz                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `GET /api/me/preferences`                    | tema (`null` se nunca escolheu) e plano                                     |
| `PATCH /api/me/preferences`                  | `{ "theme": "light" \| "dark" \| "system" }`                                |
| `PATCH /api/me/preferences` (com `language`) | `{ "language": "pt" \| "en" }`: idioma das explicações da correção          |
| `PUT /api/me/premium`                        | `{ "plan": "MONTHLY" \| "YEARLY" }`: assinatura **simulada** (sem cobrança) |
| `DELETE /api/me/premium`                     | cancela                                                                     |
| `GET /api/me/history/export`                 | histórico em CSV; `403 PREMIUM_REQUIRED` para quem não é premium            |

Excluir a conta (própria ou pelo admin) apaga o documento. Os testes usam um armazenamento em memória; para testar o Mongo de verdade, rode com `MONGO_TEST_URL=mongodb://localhost:27017`.

## Subir tudo com Docker

```bash
cd backend
cp .env.example .env
docker compose up -d --build
docker compose exec api npm run db:seed
```

- API: http://localhost:3333/api
- Documentação (Swagger): http://localhost:3333/api/docs
- As migrations rodam sozinhas quando o contêiner da API sobe.
- O seed cria o admin do `.env` (`admin@revcode.dev` / `admin12345`), um usuário `demo@revcode.dev` / `demo12345` e 5 desafios publicados. Pode rodar de novo sem duplicar nada.

## Desenvolver fora do Docker

```bash
docker compose up -d db        # só o Postgres
npm install
npm run db:deploy              # aplica as migrations
npm run db:seed
npm run dev                    # http://localhost:3333
```

Mudou o `prisma/schema.prisma`? Gere uma migration nova com `npm run db:migrate -- --name descricao`.

## Testes

Os testes sobem o app em memória e fazem requisições HTTP contra um Postgres de verdade, no banco `revcode_test`, que o `docker compose` cria na primeira subida. Um relógio fixo é injetado para testar troca de dia e streak.

```bash
docker compose up -d db
npm test
npm run typecheck
```

Se o volume do Postgres já existia antes do `docker/init-test-db.sql`, crie o banco de teste à mão:

```bash
docker compose exec db createdb -U revcode revcode_test
```

## Rotas

Tudo sob `/api`. Erros sempre como `{ "error": { "code", "message" } }`.

| Rota                                                                                     | Quem    | O que faz                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                                                            | público | Status da API e do banco                                                                                                  |
| `POST /auth/register`, `POST /auth/login`                                                | público | Cadastro e login (devolvem `token` + `user`)                                                                              |
| `GET/PATCH/DELETE /me`, `PUT /me/password`                                               | usuário | Conta                                                                                                                     |
| `GET /daily`                                                                             | usuário | Desafios de hoje com estado `AVAILABLE`, `LOCKED` ou `DONE`                                                               |
| `GET /challenges/:id`                                                                    | usuário | Código do desafio, sem gabarito                                                                                           |
| `POST /challenges/:id/submissions`                                                       | usuário | Envia `{ marks: [{ line, category }] }` e recebe a correção                                                               |
| `GET /challenges/:id/result`                                                             | usuário | Correção de um desafio já enviado                                                                                         |
| `GET /me/history`, `GET /me/stats`                                                       | usuário | Histórico paginado e métricas                                                                                             |
| `GET /admin/overview`                                                                    | admin   | Números gerais: usuários, desafios por situação, envios e quantos dias de desafio ainda tem em estoque                    |
| `/admin/challenges` (CRUD, `publish`, `archive`)                                         | admin   | Banco de desafios. A listagem aceita `q` (título), `status`, `format`, `origin`, `difficulty`, `page` e `pageSize`        |
| `POST /admin/challenges/import`                                                          | admin   | Importa até 100 desafios de uma vez, tudo ou nada (`publish: true` já publica). É por aqui que o gerador de IA vai entrar |
| `GET /admin/daily?from&to`                                                               | admin   | Calendário de um período (até 92 dias), com quantos envios cada dia teve                                                  |
| `GET/PUT/DELETE /admin/daily/:date`                                                      | admin   | Vê, define ou limpa os desafios de uma data                                                                               |
| `GET /admin/users`, `GET/PATCH/DELETE /admin/users/:id`, `PUT /admin/users/:id/password` | admin   | Usuários: busca (`q`, `role`), resumo, edição de nome/e-mail/papel, nova senha e exclusão                                 |
| `GET /admin/ia/status`                                                                   | admin   | Serviço das IAs no ar?, modo (modelos ou teste), estado dos 3 modelos e da última geração                                 |
| `POST /admin/ia/generate`                                                                | admin   | `{ quantity }` (1 a 50): pede desafios novos ao gerador, que roda em segundo plano                                        |
| `GET /admin/ia/queue`                                                                    | admin   | Desafios gerados, já convertidos: o que dá para importar, o motivo do que não dá e o aviso para o revisor (`attention`)   |
| `POST /admin/ia/queue/:id/reject`                                                        | admin   | `{ reason }`: rejeita um desafio gerado, que sai da fila do gerador (fica registrado quem rejeitou e por quê)             |
| `POST /admin/ia/import`                                                                  | admin   | `{ ids }`: importa como **rascunho** de origem IA; o que não cabe ou já foi importado é pulado com o motivo               |

Mande o token como `Authorization: Bearer <token>`.

## Gerador de desafios (IA)

O gerador é o serviço das IAs da pasta [`ia/`](../ia/) (subconjunto de produção do repositório
`revcode_datasets`): três modelos treinados pelo grupo
escrevem o problema, a solução limpa e a versão com os erros, e um auditor determinístico confere o gabarito.
O `docker compose` sobe o contêiner `ia`, que baixa os modelos na primeira vez e a API fala com ele por
`http://ia:8000/v1`. Fora do Docker, suba-o à parte (ver `ia/README.md`) e aponte `IA_URL` para ele.

| Variável         | Padrão                     | Para quê                                                                                                                                                                     |
| ---------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IA_URL`         | `http://127.0.0.1:8000/v1` | onde está o serviço das IAs                                                                                                                                                  |
| `IA_ADMIN_TOKEN` | vazio                      | o mesmo `--token` do serviço das IAs; fica só no backend                                                                                                                     |
| `IA_URL_DOCKER`  | `http://ia:8000/v1`        | o endereço visto de dentro do Docker (o `docker-compose.yml` usa este no lugar de `IA_URL`); `http://host.docker.internal:8000/v1` aponta para um serviço rodando na máquina |
| `IA_MODO`        | `modelos`                  | no contêiner `ia`: `modelos` (os 3 modelos) ou `teste` (desafios prontos do dataset, sem modelos)                                                                            |
| `IA_TIMEOUT_MS`  | `10000`                    | tempo máximo de cada chamada                                                                                                                                                 |

- Tudo que vem do gerador entra como **rascunho** (`origin: IA`, `source: revcode-ia`, `sourceId` = id no gerador).
  Um humano revisa e publica pela lista de desafios. O mesmo desafio não é importado duas vezes.
- O gabarito daqui tem **um problema por linha**, de 3 a 6. O do gerador pode ter vários itens na mesma linha: os da
  mesma categoria viram um só (regras e explicações juntas). Uma linha com duas categorias, ou mais de 6 linhas, não
  cabe no jogo e aparece na fila com o motivo: escolher uma das categorias puniria quem marcasse a outra.
- A fila traz também o contexto completo como a IA escreveu (`fullContext`, com assinatura e exemplos), o gabarito do
  gerador (`generatorAnswers`, que pode ter mais de um item por linha) e as suspeitas não confirmadas (`suggestions`),
  para a tela de revisão (Admin → Gerar com IA → Revisar um a um).
- `attention` na fila é um aviso do gerador para o revisor (ex.: as saídas dos exemplos foram corrigidas pelo
  consenso das soluções, e o texto do enunciado pode ter ficado incoerente).
- Gerador fora do ar: `GET /admin/ia/status` responde `online: false` com a mensagem; as outras rotas, `503`
  (`IA_UNAVAILABLE`). Token errado no `IA_ADMIN_TOKEN` vira `502` (`IA_TOKEN_INVALID`).

## Regras

- "Hoje" segue o fuso de `TIMEZONE` (padrão `America/Sao_Paulo`).
- Se ninguém definiu os desafios de uma data, a API escolhe os 2 publicados mais antigos que nunca caíram e grava a escolha: todo mundo recebe os mesmos. Um desafio nunca cai em dois dias; se o banco acabar, o dia vem com menos desafios (ou nenhum) até alguém publicar mais. O seed tem 5, o que dá para uns 2 dias e meio.
- O desafio 2 só libera depois que o 1 foi enviado. Cada desafio aceita um envio só.
- Pontuação: acerto +10, marcação errada −5, deixou passar 0. Linha certa com categoria errada conta como marcação errada (`src/lib/scoring.ts`).
- Desafio que já recebeu envios não pode mudar código nem gabarito e não pode ser excluído, só arquivado.
- O calendário de uma data só muda (ou é limpo) enquanto ninguém jogou nela, e um desafio não pode ser escalado em dois dias.
- O sistema nunca fica sem administrador: não dá para rebaixar nem excluir o último. A própria conta se exclui por `DELETE /me`.
