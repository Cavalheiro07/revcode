# RevCode

Jogo diário de **revisão de código em Python**: todo dia, todos os jogadores recebem o mesmo trecho de código, que
funciona, mas tem de 3 a 6 problemas de legibilidade e manutenção (clean code). O jogador aponta a linha e a
categoria de cada problema; acerto soma ponto, marcação errada desconta. Depois de responder, vê a explicação de cada
problema e a versão limpa do código. Os desafios são gerados por três modelos de IA treinados pelo grupo e revisados
por um humano antes de publicar.

Trabalho da disciplina de Arquitetura e Projeto de Software sobre o projeto do Projeto Integrador VI (Engenharia de
Software, 2026): o que mudou no projeto por causa de arquitetura, SOLID, Clean Code e padrões GoF está em
[docs/](docs/), com os PRs de cada mudança.

## Integrantes

| Nome | RA | GitHub |
|---|---|---|
| Guilherme Padilha Freire Alves | 24005138 | [@GuilhermePadilhaFreireAlves](https://github.com/GuilhermePadilhaFreireAlves) |
| Gustavo de Assis Cavalheiro | 24003360 | [@Cavalheiro07](https://github.com/Cavalheiro07) |
| Jefferson Andrey Dias Cardoso | 24017498 | [@jeffersonandrey](https://github.com/jeffersonandrey) |
| João Pedro de Moura Bortoloti | 24020462 | [@JoaoBortoloti](https://github.com/JoaoBortoloti) |
| Kauã Kouqui Uemura Zauli | 24027746 | [@Kouqui](https://github.com/Kouqui) |
| Christian Lindoso Froz | 24017604 | [@christianlf](https://github.com/christianlf) |

O Christian entrou no grupo para este trabalho; os outros cinco fazem o Projeto Integrador juntos.

## O que tem neste repositório

| Pasta | O que é |
|---|---|
| [`backend/`](backend/) | API REST em Node 22 + Fastify + Prisma (PostgreSQL), com as preferências dos usuários no MongoDB |
| [`frontend/`](frontend/) | Aplicação web em React + Vite |
| [`ia/`](ia/) | Serviço das IAs em Python: os 3 modelos (llama.cpp, em CPU), o auditor que define o gabarito e a API de geração |
| [`docs/`](docs/) | Documentação da disciplina (contexto, qualidade, arquitetura, SOLID, Clean Code, GoF) |
| [`adrs/`](adrs/) | Registros de decisões de arquitetura |
| [`diagrams/`](diagrams/) | Fontes dos diagramas (Mermaid) |

## Como rodar

Pré-requisitos: [Docker Desktop](https://www.docker.com/products/docker-desktop/) aberto e Git. Para o gerador de IA
de verdade, ~6 GB de RAM livres e ~8 GB de disco (sem isso, use o modo de teste abaixo).

```bash
git clone https://github.com/Cavalheiro07/revcode.git
cd revcode
docker compose -f docker-compose.local.yml up --build
```

No Linux e no Mac também dá para usar `./revcode.sh`, que confere os pré-requisitos antes. Sobe PostgreSQL, MongoDB,
migrations e seed, API, frontend e o serviço das IAs:

| O quê | Onde |
|---|---|
| Aplicação | http://localhost:5173 |
| API | http://localhost:3333/api |
| Documentação da API (Swagger) | http://localhost:3333/api/docs |
| Jogador de teste | `demo@revcode.dev` / `demo12345` |
| Administrador de teste | `admin@revcode.dev` / `admin12345` |

Na primeira subida, o serviço das IAs baixa os modelos (~5 GB, uma vez só, sem login). Sem RAM para eles:

```bash
# Linux, Mac ou Git Bash
IA_MODO=teste docker compose -f docker-compose.local.yml up --build
```

```powershell
# Windows (PowerShell)
$env:IA_MODO='teste'; docker compose -f docker-compose.local.yml up --build
```

Parar: `docker compose -f docker-compose.local.yml down` (com `-v`, apaga também os bancos e os modelos baixados).
Rodar cada parte fora do Docker: [backend/README.md](backend/README.md), [frontend/README.md](frontend/README.md) e
[ia/README.md](ia/README.md). Uso do sistema, revisão dos desafios gerados e problemas comuns:
[docs/operacao.md](docs/operacao.md).

## Linters, formatação e testes

| Parte | Ferramenta | Comandos |
|---|---|---|
| Backend | ESLint + Prettier, TypeScript, Vitest | `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (em `backend/`) |
| Frontend | ESLint + Prettier | `npm run lint`, `npm run format:check`, `npm run build` (em `frontend/`) |
| Serviço das IAs | ruff + pytest | `ruff check .`, `ruff format --check .` e `python -m pytest tests` (em `ia/`) |

O workflow [lint.yml](.github/workflows/lint.yml) roda tudo isso em todo PR, e o `main` só aceita merge com ele verde.

## Como contribuímos

- O `main` é protegido: toda mudança entra por **pull request**, com aprovação de outro integrante e o workflow verde.
- Um ramo por mudança, com o tipo no nome: `feat/`, `fix/`, `refactor/`, `docs/`, `chore/`, `ci/`.
- Commits no padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/).
- A descrição do PR segue o [modelo](.github/pull_request_template.md) e cita o padrão, princípio ou ADR aplicado.
- Estratégia de merge única: **merge commit**.

## Mapa da documentação

| Documento | Conteúdo |
|---|---|
| [1. Contexto](docs/1-contexto.md) | O problema, para quem, o escopo e o que mudou em relação ao Projeto Integrador |
| [2. Atributos de qualidade](docs/2-qualidade.md) | Os três atributos mais importantes, as decisões que os atendem e o trade-off assumido |
| [3. Arquitetura](docs/3-arquitetura.md) | Estilo macro e interno, estilos descartados, diagramas C4 e de sequência |
| [4. SOLID](docs/4-solid.md) | Os cinco princípios no código, com o efeito de cada um |
| [5. Clean Code](docs/5-clean-code.md) | As práticas no código, os code smells removidos e o linter |
| [6. Padrões GoF](docs/6-gof.md) | Os padrões aplicados, com o problema, o código, o diagrama, o benefício e o custo |
| [7. Padrão transversal](docs/7-transversal.md) | Camada anticorrupção e resiliência na integração com o serviço das IAs |
| [8. Conclusão](docs/8-conclusao.md) | O que funcionou, o que não funcionou e as referências |
| [ADRs](adrs/) | As decisões de arquitetura, uma por arquivo |
| [Diagramas](diagrams/) | As fontes dos diagramas em Mermaid |
| [Operação](docs/operacao.md) | Roteiro de teste, revisão dos desafios gerados e problemas comuns |
| [Visão geral do produto](VISAO_GERAL.md) | Regras do jogo, categorias e o pipeline de IA |
