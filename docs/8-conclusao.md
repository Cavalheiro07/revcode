# 8. Conclusão

## O que funcionou

- **Reconstruir por PRs** em vez de importar o projeto inteiro obrigou cada integrante a ler e entender a parte que
  subiu, e deixou no histórico quem fez e quem revisou cada parte.
- **O linter como regra do repositório** achou problemas reais no código do Projeto Integrador: chave duplicada nas
  traduções, import sem uso e uma função acima do limite de complexidade.
- **Injeção de dependências em `buildApp`** permitiu testar o desafio diário mudando o dia, simular o serviço das IAs
  fora do ar e rodar tudo sem MongoDB.
- **ADRs curtos, um por decisão**: o ADR-0007 substituindo o 0006 mostra uma decisão que mudou por um problema medido
  (o link sem versão do Kaggle servindo o modelo antigo).
- **Os padrões entraram onde havia problema**: a corrente separou validação de montagem na importação, e a segregação
  das preferências fez o compilador impedir usos indevidos.

## O que não funcionou

- **A fronteira entre os módulos é só convenção**: nada impede um módulo de usar tabelas de outro pelo Prisma.
- **Strategy com dois serviços é pouco**: o ganho foi mais de organização e de teste do que de reúso.
- **A geração continua lenta** (2 desafios aprovados em 24 tentativas na primeira geração), por causa do trade-off de
  [qualidade](2-qualidade.md).
- **O jogo depende do MongoDB**: com ele fora do ar, o desafio do dia responde 500. Ler o plano e o idioma com um valor
  padrão na falha resolveria.
- **O trabalho ficou concentrado no fim**: a maior parte dos PRs é de 29 e 30/11, e o rodízio de revisão do ADR-0005 não
  aconteceu: um integrante fez a maioria das revisões.
- **O frontend não tem testes**: só lint e build no CI.

## O que faríamos diferente

- Ligar o linter e o CI **no primeiro dia** do Projeto Integrador, em vez de adequar o código depois.
- Escrever os ADRs **junto com a decisão**, não depois: alguns contextos foram reconstruídos de memória.
- Verificar a fronteira entre os módulos com uma regra de lint de imports (por exemplo, `eslint-plugin-boundaries`).
- Testes de componente no frontend desde o começo (Vitest + Testing Library).

## Referências

- ABREU, Douglas Henrique Siqueira. *Estilos arquiteturais de software: guia de consulta*. Campinas, 2026. Livro da
  disciplina Padrões e Arquitetura de Software, PUC-Campinas.
- REFACTORING GURU. *Padrões de projeto*. 2014–2026. Disponível em: https://refactoring.guru/pt-br/design-patterns.
- REFACTORING GURU. *Refatoração: code smells e técnicas*. 2014–2026. Disponível em: https://refactoring.guru/pt-br/refactoring.
- MARTIN, Robert C. *Código limpo: habilidades práticas do Agile Software*. Rio de Janeiro: Alta Books, 2009.
- GAMMA, Erich; HELM, Richard; JOHNSON, Ralph; VLISSIDES, John. *Padrões de projeto: soluções reutilizáveis de
  software orientado a objetos*. Porto Alegre: Bookman, 2000.
- EVANS, Eric. *Domain-Driven Design: atacando as complexidades no coração do software*. Rio de Janeiro: Alta Books,
  2016.
- NYGARD, Michael T. *Release It! Design and Deploy Production-Ready Software*. 2. ed. Pragmatic Bookshelf, 2018.
- BROWN, Simon. *The C4 model for visualising software architecture*. 2018. Disponível em: https://c4model.com.
- NYGARD, Michael T. *Documenting Architecture Decisions*. 2011. Disponível em:
  https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions.
- ISO/IEC 25010:2023. *Systems and software engineering: product quality model*. Genebra: ISO, 2023.
- CONVENTIONAL COMMITS. *Conventional Commits 1.0.0*. 2019. Disponível em: https://www.conventionalcommits.org/pt-br/v1.0.0/.
