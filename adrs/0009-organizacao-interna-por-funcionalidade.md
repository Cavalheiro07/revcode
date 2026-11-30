# ADR-0009: Backend organizado por funcionalidade, com a composição num ponto só

- **Status:** aceito
- **Data:** 2026-11-27
- **PR que implementou:** [#3](https://github.com/Cavalheiro07/revcode/pull/3) e [#49](https://github.com/Cavalheiro07/revcode/pull/49)

## Contexto

Com o estilo macro decidido ([ADR-0001](0001-monolito-modular-e-servico-de-ia.md)), faltava decidir como organizar o
código dentro do backend. Cada integrante ficou com uma funcionalidade (autenticação, preferências, desafio diário,
métricas, admin), e os testes precisavam trocar o banco de preferências, o relógio e o serviço das IAs sem mexer nos
módulos.

## Decisão

- `src/modules/`: **um plugin Fastify por funcionalidade**, com as rotas, a validação da entrada (Zod) e a
  orquestração daquela funcionalidade.
- `src/lib/`: as **regras compartilhadas, sem HTTP** (pontuação, calendário do dia, preferências, integração com as
  IAs, erros, usuários).
- `src/plugins/`: o que vale para todas as rotas (autenticação JWT e papel de admin).
- `src/app.ts` é a **raiz de composição**: recebe as dependências (`AppDeps`) e registra tudo; `src/server.ts` cria as
  implementações reais, e `test/helpers.ts` cria as de teste.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Camadas técnicas (`controllers/`, `services/`, `repositories/`) | Espalha cada funcionalidade por três pastas e faz duas pessoas editarem as mesmas pastas o tempo todo |
| Hexagonal completa (portas e adaptadores para tudo) | O Prisma já é a camada de acesso a dados; portas só valem onde há troca real de implementação (preferências e IAs), e é só lá que elas existem |

## Consequências

**Positivas**

- Cada PR de funcionalidade mexe na própria pasta e numa linha de `app.ts`.
- Os testes trocam as dependências sem alterar os módulos (ver docs/4-solid.md, inversão de dependência).

**Negativas**

- Os módulos acessam o Prisma direto: uma mudança de esquema pode exigir mexer em vários módulos.
- Um módulo que cresce demais precisa ser dividido à mão (foi o caso do admin de desafios).
