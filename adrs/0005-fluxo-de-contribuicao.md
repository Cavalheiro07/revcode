# ADR-0005: Main protegido, PR revisado e merge commit como estratégia única

- **Status:** aceito
- **Data:** 2026-11-24
- **PR que implementou:** [#1](https://github.com/Cavalheiro07/revcode/pull/1) e [#7](https://github.com/Cavalheiro07/revcode/pull/7)

## Contexto

Seis pessoas mexem no mesmo repositório, em backend, frontend e serviço das IAs. A disciplina pede que o histórico
mostre a contribuição de cada um e que as decisões fiquem rastreáveis até o PR que as implementou.

## Decisão

- O `main` é **protegido**: só recebe mudanças por pull request, com **uma aprovação** de outro integrante, as
  conversas resolvidas e o workflow `lint.yml` verde. Ninguém, nem o administrador, faz push direto ou force push.
- **Merge commit** é a única estratégia de merge habilitada; o ramo é apagado depois do merge.
- Ramos com o tipo no nome (`feat/`, `fix/`, `refactor/`, `docs/`, `chore/`, `ci/`), commits no padrão Conventional
  Commits e a descrição do PR no modelo de `.github/pull_request_template.md`.
- Todos abrem e revisam PRs: os revisores são combinados em rodízio.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Squash merge | Junta os commits do PR num só e apaga o passo a passo de quem fez cada parte |
| Rebase merge | Reescreve os commits no `main`; o PR deixa de aparecer como um bloco no histórico |
| Push direto no `main` com revisão depois | A revisão vira opcional e o CI quebrado chega ao `main` |

## Consequências

**Positivas**

- `git log --first-parent main` lista um merge por PR: cada mudança tem autor, revisor e discussão.
- Nenhum código entra sem lint, formatação e testes passando.

**Negativas**

- O histórico tem um commit de merge a mais por PR.
- Um PR parado à espera de revisão atrasa quem depende dele: as datas e os revisores ficam combinados com antecedência.
