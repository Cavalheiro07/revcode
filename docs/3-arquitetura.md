# 3. Arquitetura

## Plano macro: monólito modular, mais um serviço para as IAs

O jogo é um **monólito modular** (livro, capítulo 6): um processo
Node com módulos por funcionalidade e um banco relacional. A geração de desafios fica num **serviço separado** em
Python, chamado só pelo painel do admin. A decisão está no [ADR-0001](../adrs/0001-monolito-modular-e-servico-de-ia.md).

**Quando adotar** (o que o livro pede e o RevCode tem): equipe pequena (seis pessoas), um domínio só, um banco
relacional com regras que cruzam tabelas (o envio e as marcações são gravados juntos; o calendário de uma data é trocado
numa transação) e carga baixa (um desafio
por dia). São os sinais da seção 6.5, "Quando adotar" (livro, p. 50): fronteiras internas com um time pequeno, transações
que cruzam assuntos e nenhuma plataforma de operação distribuída.

**Quando evitar** (o que o RevCode não tem): partes com carga ou ritmo de entrega muito diferentes, ou times
independentes por parte. A exceção é a geração: outro runtime (Python e llama.cpp), outra necessidade de memória e
falhas frequentes. Por isso ela é o único serviço separado. A seção 6.6, "Quando evitar" (livro, p. 50), cita
exatamente esses casos: escala heterogênea e partes com exigências de disponibilidade diferentes.

**Custo real:** a fronteira entre os módulos é só convenção (nada impede um módulo de usar tabelas de outro) e o
backend escala como um bloco só. Para o tamanho do RevCode, os dois custos são aceitáveis. A seção 6.7, "Custo real" (livro,
p. 51), coloca a operação do estilo como muito mais barata que a de microsserviços, e a seção 6.6 avisa que fronteira
sem verificação é fronteira ficcional, por isso a regra de lint de imports está entre as melhorias da
[conclusão](8-conclusao.md).

### C4, nível 1: contexto

```mermaid
flowchart LR
    jogador["Jogador<br/>[Pessoa]<br/><small>Resolve o desafio do dia</small>"]
    admin["Admin<br/>[Pessoa]<br/><small>Gera, revisa e agenda desafios</small>"]
    revcode["RevCode<br/>[Sistema]<br/><small>Jogo diário de revisão de código Python</small>"]
    kaggle["Kaggle<br/>[Sistema externo]<br/><small>Modelos e dados de exemplo</small>"]
    jogador -- "chamada<br/>HTTP" --> revcode
    admin -- "chamada<br/>HTTP" --> revcode
    revcode -- "fluxo<br/>download na 1ª subida" --> kaggle
    classDef pessoa fill:#08427b,color:#fff,stroke:#052e56
    classDef sistema fill:#1168bd,color:#fff,stroke:#0b4884
    classDef externo fill:#999,color:#fff,stroke:#6b6b6b
    class jogador,admin pessoa
    class revcode sistema
    class kaggle externo
```

### C4, nível 2: contêineres

```mermaid
flowchart LR
    usuario["Jogador ou admin<br/>[Pessoa]"]
    subgraph rc["RevCode"]
        front["Frontend<br/>[Contêiner: React + Vite]<br/><small>frontend/</small>"]
        api["Backend<br/>[Contêiner: Node 22 + Fastify]<br/><small>backend/</small>"]
        ia["Serviço das IAs<br/>[Contêiner: Python + llama.cpp]<br/><small>ia/</small>"]
        pg[("PostgreSQL<br/>[Banco: Prisma]<br/><small>usuários, desafios, envios</small>")]
        mongo[("MongoDB<br/>[Banco]<br/><small>preferências</small>")]
        vol[("Volume ia-modelos<br/>[Arquivos GGUF]")]
    end
    kaggle["Kaggle<br/>[Sistema externo]"]
    usuario -- "chamada<br/>HTTP" --> front
    front -- "chamada<br/>HTTP/JSON, JWT" --> api
    api -- "chamada<br/>SQL" --> pg
    api -- "chamada<br/>protocolo MongoDB" --> mongo
    api -- "chamada<br/>HTTP/JSON, só admin" --> ia
    ia -- "arquivo<br/>lê os modelos" --> vol
    ia -- "fluxo<br/>download HTTPS" --> kaggle
    classDef pessoa fill:#08427b,color:#fff,stroke:#052e56
    classDef conteiner fill:#438dd5,color:#fff,stroke:#2e6295
    classDef externo fill:#999,color:#fff,stroke:#6b6b6b
    class usuario pessoa
    class front,api,ia,pg,mongo,vol conteiner
    class kaggle externo
```

No `docker-compose.local.yml` cada contêiner é um serviço (`frontend`, `api`, `ia`, `db`, `mongo`), mais um `seed`
que popula o banco na primeira subida ([ADR-0010](../adrs/0010-implantacao-com-docker-compose.md)).

## Plano interno do backend: módulos por funcionalidade sobre uma biblioteca de regras

A organização interna está no [ADR-0009](../adrs/0009-organizacao-interna-por-funcionalidade.md):

| Parte | Pasta | Papel |
|---|---|---|
| Módulos | `backend/src/modules/` | Um plugin Fastify por funcionalidade: rotas, validação (Zod) e orquestração |
| Regras | `backend/src/lib/` | Regras compartilhadas, sem rotas: pontuação, calendário, preferências, integração com as IAs |
| Plugins | `backend/src/plugins/` | Autenticação JWT e papel de admin, para todas as rotas |
| Raiz de composição | `backend/src/app.ts` | Recebe as dependências e registra tudo |
| Implementações reais | `backend/src/server.ts` | Cria o Prisma, o MongoDB, o relógio e o cliente das IAs |

A raiz de composição registra cada módulo como um plugin:

```ts
  await app.register(authPlugin);
  await app.register(
    async (api) => {
      await api.register(healthRoutes);
      await api.register(authRoutes);
      await api.register(accountRoutes);
      await api.register(preferencesRoutes);
      await api.register(challengeRoutes);
      await api.register(statsRoutes);
      await api.register(adminChallengeRoutes, { prefix: '/admin' });
      await api.register(adminCalendarRoutes, { prefix: '/admin' });
      await api.register(adminUserRoutes, { prefix: '/admin' });
      await api.register(adminIaRoutes, { prefix: '/admin' });
    },
    { prefix: '/api' },
```

[`app.ts#L105-L119`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/app.ts#L105-L119)

### C4, nível 3: componentes do backend

```mermaid
flowchart LR
    front["Frontend<br/>[Contêiner]"]
    subgraph backend["Backend (Fastify)"]
        app["Raiz de composição<br/>[Componente: src/app.ts]"]
        auth["Autenticação<br/>[Componente: src/plugins/auth.ts]"]
        jogo["Módulos do jogo<br/>[Componente: src/modules/challenges, stats, account, preferences, auth, health]"]
        adm["Módulos do admin<br/>[Componente: src/modules/admin-*]"]
        regras["Regras<br/>[Componente: src/lib/scoring, daily, schemas]"]
        prefs["Preferências<br/>[Componente: src/lib/preferences.ts]"]
        acl["Integração com as IAs<br/>[Componente: src/lib/ia.ts, ia-conversao.ts]"]
    end
    pg[("PostgreSQL")]
    mongo[("MongoDB")]
    ia["Serviço das IAs<br/>[Contêiner]"]
    front -- "chamada<br/>HTTP/JSON" --> app
    app -- chamada --> auth
    app -- chamada --> jogo
    app -- chamada --> adm
    jogo -- chamada --> regras
    jogo -- chamada --> prefs
    adm -- chamada --> regras
    adm -- chamada --> acl
    adm -- chamada --> prefs
    auth -- "chamada<br/>SQL" --> pg
    regras -- "chamada<br/>SQL" --> pg
    jogo -- "chamada<br/>SQL" --> pg
    adm -- "chamada<br/>SQL" --> pg
    prefs -- "chamada<br/>protocolo MongoDB" --> mongo
    acl -- "chamada<br/>HTTP/JSON" --> ia
    classDef componente fill:#85bbf0,color:#000,stroke:#5d82a8
    classDef conteiner fill:#438dd5,color:#fff,stroke:#2e6295
    class app,auth,jogo,adm,regras,prefs,acl componente
    class front,ia,pg,mongo conteiner
```

## Diagrama de sequência: o jogador envia a revisão

O fluxo central do jogo:

```mermaid
sequenceDiagram
    actor J as Jogador
    participant F as Frontend
    participant C as challenges.ts
    participant S as scoring.ts
    participant DB as PostgreSQL
    participant M as MongoDB (preferências)

    J->>F: marca linhas e categorias e envia
    F->>C: POST /api/challenges/:id/submissions (JWT)
    C->>DB: desafio, gabarito e envios do dia
    C->>M: plano (há desafios extras?)
    C->>C: liberado? ainda não enviado?
    C->>C: assertLinesInCode(marcações)
    C->>S: evaluate(gabarito, marcações)
    S-->>C: acertos, erros, não vistos e pontos
    C->>DB: cria Submission + SubmissionMark
    alt já havia envio (@@unique)
        DB-->>C: P2002
        C-->>F: 409 ALREADY_SUBMITTED
    else
        C->>M: idioma das explicações
        C-->>F: 201 correção por linha, explicações e versão limpa
    end
    F-->>J: tela de resultado
```

A rota é [`challenges.ts#L157`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/modules/challenges.ts#L157) e a pontuação,
[`scoring.ts#L39`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/scoring.ts#L39).

## Diagrama de sequência: o admin gera e importa desafios

```mermaid
sequenceDiagram
    actor A as Admin
    participant F as Frontend
    participant B as admin-ia.ts
    participant K as IaClient (ia.ts)
    participant IA as Serviço das IAs
    participant V as convertFromIa (ia-conversao.ts)
    participant DB as PostgreSQL

    A->>F: pede N desafios
    F->>B: POST /api/admin/ia/generate
    B->>K: gerar(N)
    K->>IA: POST /admin/gerar (sem nova tentativa)
    IA-->>K: 202 andamento
    Note over IA: IA 1 → IA 2 → IA 3 → auditor → fila (minutos por desafio)
    A->>F: abre a revisão
    F->>B: GET /api/admin/ia/queue
    B->>K: fila()
    K->>IA: GET /admin/fila (até 3 tentativas)
    IA-->>K: desafios no formato do serviço
    B->>V: convertFromIa(cada desafio)
    V-->>B: desafio do jogo ou motivo da recusa
    A->>F: importa os aprovados
    F->>B: POST /api/admin/ia/import
    B->>K: fila()
    K->>IA: GET /admin/fila
    IA-->>K: desafios no formato do serviço
    B->>V: convertFromIa(cada escolhido)
    B->>DB: cria os desafios como DRAFT
    Note over A,DB: o admin publica e agenda no calendário
```

A importação é [`admin-ia.ts#L86`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/modules/admin-ia.ts#L86); a integração está em
[7. Padrão transversal](7-transversal.md).

## Estilos considerados e descartados

| Estilo | Por que não |
|---|---|
| **Microsserviços** (contas, desafios, métricas, admin) | Seis pessoas, um banco relacional e nenhuma parte com carga própria: só traria rede, deploy e consistência distribuída. O livro (capítulo 9, seção 9.6, p. 81) diz que o estilo não se paga com time pequeno e consistência forte entre entidades. |
| **Serverless** | Os modelos têm ~5 GB e levam minutos por desafio: não cabem em funções com limite de tempo e partida a frio. O livro (capítulo 12, seção 12.6, p. 107) cita processamento longo e partida a frio como casos para evitar o estilo. |

Os diagramas também estão em [diagrams/](../diagrams/).
