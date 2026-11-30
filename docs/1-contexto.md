# 1. Contexto

## O problema e para quem

Revisar código é cobrado em todo processo seletivo e em todo time, mas quase nunca é ensinado de forma estruturada.
Com o código gerado por IA, saber ler e julgar código dos outros ficou ainda mais importante. O RevCode é um jogo
diário de **revisão de código Python** para estudantes, estagiários, desenvolvedores em início de carreira e quem
revisa código gerado por IA.

Todo dia, todos os jogadores recebem o mesmo código, que **funciona**, mas tem de 3 a 6 problemas de legibilidade e
manutenção. O jogador marca a linha e a categoria de cada problema (9 categorias); acerto soma 10 pontos e marcação
errada tira 5. Depois vê a explicação de cada problema e a versão limpa. Os desafios são gerados por três modelos de
IA treinados pelo grupo, conferidos por um auditor e revisados por um humano antes de publicar.

## Escopo

| Entra | Fica de fora |
|---|---|
| Desafio diário (2 por dia, mais 2 extras no premium), correção por linha e categoria, explicações e versão limpa | Bugs de lógica e vulnerabilidades (o código do desafio sempre funciona) |
| Conta, sequência de dias, histórico e métricas por categoria | Outras linguagens além de Python |
| Painel do admin: desafios, calendário, usuários e geração com as IAs | Ranking global e medalhas; pagamento real do premium |
| Serviço das IAs: geração, auditoria e fila de revisão | Implantação em nuvem (roda com Docker Compose, ver ADR-0010) |

## O que já existia e o que este trabalho mudou

O RevCode é o projeto do **Projeto Integrador VI** de cinco dos integrantes (Guilherme, Gustavo, Jefferson, João e
Kauã); o Christian entrou no grupo para este trabalho. O código do jogo, do painel e do serviço das IAs **já existia**
no Projeto Integrador. Neste trabalho o grupo reconstruiu o repositório módulo a módulo, um PR por parte, e mudou:

| Mudança | Por causa de | PR |
|---|---|---|
| ESLint + Prettier no backend e no frontend, ruff no serviço das IAs, tudo no CI | Clean Code | [#3](https://github.com/Cavalheiro07/revcode/pull/3), [#4](https://github.com/Cavalheiro07/revcode/pull/4), [#7](https://github.com/Cavalheiro07/revcode/pull/7), [#10](https://github.com/Cavalheiro07/revcode/pull/10) |
| `admin.ts` dividido em cadastro e calendário | SOLID (S) | [#49](https://github.com/Cavalheiro07/revcode/pull/49) |
| Utilitários de usuário fora do módulo de rotas | SOLID (S), Clean Code | [#51](https://github.com/Cavalheiro07/revcode/pull/51) |
| Interfaces de preferências separadas por uso | SOLID (I) | [#55](https://github.com/Cavalheiro07/revcode/pull/55) |
| Validação de linhas duplicada virou uma função | Clean Code | [#57](https://github.com/Cavalheiro07/revcode/pull/57) |
| Regras da conversão dos desafios em Chain of Responsibility | GoF | [#60](https://github.com/Cavalheiro07/revcode/pull/60) |
| Origem dos modelos em Strategy, com testes | GoF | [#58](https://github.com/Cavalheiro07/revcode/pull/58) |
| Nova tentativa nas leituras do serviço das IAs | Padrão transversal | [#35](https://github.com/Cavalheiro07/revcode/pull/35) |
| Versão dos modelos fixada | Decisão de arquitetura (ADR-0007) | [#54](https://github.com/Cavalheiro07/revcode/pull/54) |
| Decisões registradas como ADRs e a documentação desta pasta | Arquitetura | [adrs/](../adrs/) |

A descrição de cada PR tem uma seção **Origem**, que diz de qual parte do Projeto Integrador o código veio.
