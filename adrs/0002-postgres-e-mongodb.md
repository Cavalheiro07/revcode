# ADR-0002: PostgreSQL para o jogo e MongoDB para as preferências

- **Status:** aceito
- **Data:** 2026-11-25
- **PR que implementou:** [#2](https://github.com/Cavalheiro07/revcode/pull/2) e [#12](https://github.com/Cavalheiro07/revcode/pull/12)

## Contexto

O núcleo do jogo é relacional: um desafio tem itens de gabarito, entra no calendário de uma data, recebe envios dos
jogadores e cada envio tem marcações. A pontuação e as métricas cruzam essas tabelas, e um jogador não pode enviar
duas vezes o mesmo desafio. Já as preferências (tema, idioma e plano premium) são um documento pequeno por usuário,
lido a cada tela e sem relação com o resto. A disciplina de banco de dados do curso pedia um banco não relacional no
projeto.

## Decisão

O jogo fica no **PostgreSQL**, acessado pelo **Prisma** (esquema e migrações em `backend/prisma/`). As preferências
ficam no **MongoDB**, uma coleção com um documento por usuário, atrás das interfaces de `backend/src/lib/preferences.ts`.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Tudo no PostgreSQL | Seria o mais simples, mas o projeto precisava usar um banco não relacional |
| Tudo no MongoDB | Perde as chaves estrangeiras e as restrições de unicidade (um envio por jogador e desafio) que protegem a pontuação |
| SQL puro, sem ORM | Mais código repetido para mapear resultados; o Prisma gera os tipos a partir do esquema |

## Consequências

**Positivas**

- As regras de integridade do jogo ficam no banco (chaves e `@@unique`), não só no código.
- Sem `MONGO_URL`, a API usa uma implementação em memória das mesmas interfaces (os testes usam essa).

**Negativas**

- Dois bancos para subir, fazer backup e monitorar.
- Excluir uma conta mexe nos dois bancos sem transação entre eles: as preferências são apagadas depois do usuário.
