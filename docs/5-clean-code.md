# 5. Clean Code

O RevCode é um jogo sobre Clean Code, então o próprio código segue o que o jogo cobra. Os nomes de code smells e de
refatorações são os do catálogo do [Refactoring Guru](https://refactoring.guru/pt-br/refactoring).

## Nomes claros

Constantes e funções dizem o que guardam e o que fazem. A pontuação do jogo:

```ts
export const POINTS = { hit: 10, wrong: -5, missed: 0 } as const;
```

[`scoring.ts#L4`](https://github.com/Cavalheiro07/revcode/blob/5a7e023eb2f77211d8d2570656ba83c97eb4b7b6/backend/src/lib/scoring.ts#L4)

## Funções pequenas, com uma responsabilidade e poucos parâmetros

Cada regra da conversão é uma classe de poucas linhas com um método:

```ts
class HasCode extends ConversionCheck {
  protected problem({ desafio }: Review) {
    return desafio.codigo_exibido?.trim() && desafio.codigo_limpo?.trim() ? null : 'O desafio veio sem código.';
  }
}
```

[`ia-conversao.ts#L124-L128`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/lib/ia-conversao.ts#L124-L128)

O ESLint limita parâmetros, aninhamento e complexidade, todos como erro:

```js
      'max-params': ['error', 4],
      'max-depth': ['error', 3],
      complexity: ['error', 12],
      eqeqeq: ['error', 'always'],
      'no-else-return': 'error',
```

[`eslint.config.js#L16-L20`](https://github.com/Cavalheiro07/revcode/blob/00bc3ebafeded8712f6f0d2c77c47803f83ce1bc/backend/eslint.config.js#L16-L20)

## Sem duplicação relevante

A mesma validação de linhas estava copiada no gabarito do admin e nas marcações do jogador (smell **Duplicate
Code**). A refatoração **Extract Method** deixou uma função só, com as mensagens de cada caso como parâmetro
([#57](https://github.com/Cavalheiro07/revcode/pull/57)):

```ts
export function assertLinesInCode(code: string, lines: number[], errors: LineErrors) {
  const total = lineCount(code);
  const seen = new Set<number>();
  for (const line of lines) {
    if (line > total) throw badRequest(errors.code, errors.outside(line));
    if (seen.has(line)) throw badRequest(errors.code, errors.repeated(line));
    seen.add(line);
  }
}
```

[`schemas.ts#L39-L47`](https://github.com/Cavalheiro07/revcode/blob/5a7e023eb2f77211d8d2570656ba83c97eb4b7b6/backend/src/lib/schemas.ts#L39-L47)

## Baixo acoplamento e alta coesão

- **Coesão:** cada módulo de `src/modules/` cuida de uma funcionalidade, e `src/lib/` reúne regras sem HTTP
  ([ADR-0009](../adrs/0009-organizacao-interna-por-funcionalidade.md)).
- **Acoplamento:** os módulos dependem de interfaces pequenas, não do MongoDB nem do `fetch`. O desafio diário só
  conhece a leitura das preferências:

```ts
  const preferences: PreferencesReader = app.deps.preferences;
```

[`challenges.ts#L70`](https://github.com/Cavalheiro07/revcode/blob/5a7e023eb2f77211d8d2570656ba83c97eb4b7b6/backend/src/modules/challenges.ts#L70)

## Comentários só para explicar o porquê

```ts
/**
 * Esperas antes de cada nova tentativa (ms). Só as leituras (GET) tentam de novo: repetir um POST poderia gerar
 * desafios duas vezes. Uma falha passageira (o serviço reiniciando, a rede piscando) não chega ao admin.
 */
```

[`ia.ts#L65-L68`](https://github.com/Cavalheiro07/revcode/blob/76523a78c85aca57763c97f067bafae873831d69/backend/src/lib/ia.ts#L65-L68)

O comentário explica por que só as leituras repetem, o que o código sozinho não diz.

## Tratamento de erro explícito

Erros de negócio têm código e status (`AppError`), e um tratador único traduz tudo para a resposta HTTP:

```ts
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
```

[`errors.ts#L1-L9`](https://github.com/Cavalheiro07/revcode/blob/5a7e023eb2f77211d8d2570656ba83c97eb4b7b6/backend/src/lib/errors.ts#L1-L9)

O tratador fica em [`app.ts#L71`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/app.ts#L71). No serviço das IAs, o ruff proíbe `except:`
genérico e erro silenciado (regras `BLE`, `S110` e `S112`).

## Code smells removidos

| Smell (Refactoring Guru) | Onde estava | Refatoração | PR |
|---|---|---|---|
| Duplicate Code | validação de linhas em `admin-challenges.ts` e `challenges.ts` | Extract Method | [#57](https://github.com/Cavalheiro07/revcode/pull/57) |
| Large Class | `admin.ts` com cadastro e calendário | Extract Class | [#49](https://github.com/Cavalheiro07/revcode/pull/49) |
| Feature Envy | módulos de admin usando funções do módulo de rotas de cadastro | Move Method | [#51](https://github.com/Cavalheiro07/revcode/pull/51) |
| Long Method | `call` no `lib/ia.ts`, com complexidade 14 (o limite do ESLint é 12) | Extract Method (`attempt`) | [#35](https://github.com/Cavalheiro07/revcode/pull/35) |
| Switch Statements | `if servico == "kaggle"` no download dos modelos | Replace Conditional with Polymorphism | [#58](https://github.com/Cavalheiro07/revcode/pull/58) |
| Dead Code | import sem uso num teste e chave duplicada nas traduções | Remove | [#41](https://github.com/Cavalheiro07/revcode/pull/41), [#4](https://github.com/Cavalheiro07/revcode/pull/4) |

## Linter e formatação

| Parte | Ferramenta | Configuração | Comando |
|---|---|---|---|
| Backend | ESLint 9 + typescript-eslint, Prettier | [`backend/eslint.config.js`](../backend/eslint.config.js), [`backend/.prettierrc.json`](../backend/.prettierrc.json) | `npm run lint` e `npm run format:check` (em `backend/`) |
| Frontend | ESLint 9 (React, Hooks, React Refresh), Prettier | [`frontend/eslint.config.js`](../frontend/eslint.config.js) | `npm run lint` e `npm run format:check` (em `frontend/`) |
| Serviço das IAs | ruff | [`ia/ruff.toml`](../ia/ruff.toml) | `ruff check .` e `ruff format --check .` (em `ia/`) |

As regras do ruff são as mesmas que o jogo cobra (código morto, comentário de código, `except` genérico, números
mágicos, aninhamento):

```toml
select = ["E", "F", "W", "B", "SIM", "RET", "ERA", "PLW", "PLR2004", "BLE", "S110", "S112", "I", "ARG"]
```

[`ruff.toml#L7`](https://github.com/Cavalheiro07/revcode/blob/5a7e023eb2f77211d8d2570656ba83c97eb4b7b6/ia/ruff.toml#L7)

O workflow [`lint.yml`](../.github/workflows/lint.yml) roda tudo em todo PR, e o `main` só aceita merge com ele verde
([ADR-0005](../adrs/0005-fluxo-de-contribuicao.md)): o `main` passa sem erro e sem aviso.

**Limite conhecido:** o ESLint não limita o tamanho das funções. Os plugins de rotas são longos (o de `admin-challenges.ts`
passa de 180 linhas) porque reúnem as rotas de uma funcionalidade, e `gerar_desafio`, em `ia/gerar.py`, tem 7 parâmetros.

## Testes

| Onde | Como rodar | O que cobrem |
|---|---|---|
| `backend/test/` (Vitest) | `npm test` em `backend/`, com o PostgreSQL de teste (`docker compose -f backend/docker-compose.yml up -d db`) | Cadastro e login, conta, preferências, desafio diário e troca de dia, pontuação e explicações, métricas, admin de desafios, calendário e usuários, cliente e conversão das IAs, nova tentativa |
| `ia/tests/` (pytest) | `python -m pytest tests` em `ia/` | As estratégias de origem dos modelos e as regras do auditor e dos leitores, sem rede |
