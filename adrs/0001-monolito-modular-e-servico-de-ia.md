# ADR-0001: Backend como monólito modular e as IAs num serviço separado

- **Status:** aceito
- **Data:** 2026-11-25
- **PR que implementou:** [#3](https://github.com/Cavalheiro07/revcode/pull/3) e [#10](https://github.com/Cavalheiro07/revcode/pull/10)

## Contexto

O RevCode tem duas partes com necessidades bem diferentes. O jogo (contas, desafio diário, correção, métricas e o
painel do admin) é um sistema de regras de negócio sobre um banco relacional, feito por seis pessoas em paralelo. A
geração dos desafios roda três modelos de linguagem em Python (llama.cpp), precisa de ~6 GB de RAM e leva minutos por
desafio. O grupo não tem equipe de operação, e a carga esperada é pequena: um desafio por dia, poucos acessos
simultâneos.

## Decisão

O backend é **um único processo Node (Fastify) dividido em módulos por funcionalidade** (a organização interna está
no [ADR-0009](0009-organizacao-interna-por-funcionalidade.md)). As IAs ficam num **serviço Python separado** (`ia/`),
com API HTTP própria, que o backend chama só nas rotas do admin.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Microsserviços por funcionalidade (contas, desafios, métricas) | Rede, deploy e consistência entre serviços para um time de seis e um banco só; nenhum módulo tem carga que justifique escalar separado |
| As IAs dentro do backend (Node chamando Python por subprocesso) | Um modelo travado ou sem memória derrubaria o jogo; o runtime do Python e o llama.cpp inchariam a imagem do backend |
| Um backend em Python para usar o mesmo runtime das IAs | O grupo domina TypeScript no front e no back; o serviço das IAs já vinha pronto do Projeto Integrador |

## Consequências

**Positivas**

- Uma imagem, um deploy e um banco para o jogo; uma transação cobre qualquer regra do jogo.
- Se o serviço das IAs cair, o jogador continua jogando: só o painel de geração do admin fica indisponível.

**Negativas**

- A fronteira entre os módulos é só convenção (pastas e imports): nada impede um módulo de usar tabelas de outro.
- A integração HTTP com as IAs precisa de tradução e de tratamento de falha (ver o
  [ADR-0008](0008-camada-anticorrupcao-e-resiliencia.md)).
