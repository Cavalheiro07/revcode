# 4. SOLID

Os cinco princípios no código do RevCode, com o trecho, o efeito e, quando houve refatoração, o PR do antes e depois.

## S: Responsabilidade única

**Antes:** o `admin.ts` do Projeto Integrador cuidava do cadastro de desafios **e** do calendário do desafio diário:
dois motivos para mudar no mesmo arquivo:

```ts
    '/challenges',
```

[`admin.ts#L83`](https://github.com/Cavalheiro07/revcode/blob/ba06bcfa996b4148f8267aac61c050d3630f5970/backend/src/modules/admin.ts#L83)

```ts
    '/daily',
```

[`admin.ts#L259`](https://github.com/Cavalheiro07/revcode/blob/ba06bcfa996b4148f8267aac61c050d3630f5970/backend/src/modules/admin.ts#L259)

**Depois** ([#49](https://github.com/Cavalheiro07/revcode/pull/49)), cada um no seu módulo:

```ts
export const adminChallengeRoutes: FastifyPluginAsyncZod = async (app) => {
```

[`admin-challenges.ts#L63`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/modules/admin-challenges.ts#L63)

```ts
export const adminCalendarRoutes: FastifyPluginAsyncZod = async (app) => {
```

[`admin-calendar.ts#L19`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/modules/admin-calendar.ts#L19)

No mesmo espírito, as regras de usuário usadas por quatro módulos saíram do módulo de rotas de cadastro
([#51](https://github.com/Cavalheiro07/revcode/pull/51)):

```ts
export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS);
export const checkPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
```

[`users.ts#L19-L20`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/users.ts#L19-L20)

**Efeito:** uma mudança no calendário não toca no cadastro, e os módulos de admin deixaram de importar um módulo de
rotas para usar funções de senha.

## O: Aberto/fechado

Uma regra nova da conversão dos desafios da IA é uma classe nova encaixada na corrente, sem editar as outras
([#60](https://github.com/Cavalheiro07/revcode/pull/60)):

```ts
const CHECKS = new HasCode();
CHECKS.setNext(new OneCategoryPerLine())
  .setNext(new KnownCategories())
  .setNext(new LineCountInRange())
  .setNext(new LinesInsideCode());
```

[`ia-conversao.ts#L168-L172`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/lib/ia-conversao.ts#L168-L172)

O mesmo no serviço das IAs: um serviço de download novo é uma classe e uma entrada no dicionário
([#58](https://github.com/Cavalheiro07/revcode/pull/58)):

```python
ORIGENS: dict[str, type[Origem]] = {"kaggle": OrigemKaggle, "hf": OrigemHuggingFace}
```

[`baixar_modelos.py#L85`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/ia/baixar_modelos.py#L85)

**Efeito:** acrescentar uma regra ou uma origem não arrisca quebrar as que já funcionam.

## L: Substituição de Liskov

`MemoryPreferencesStore` e `MongoPreferencesStore` cumprem o mesmo contrato (preferências vazias para quem nunca
salvou, `remove` de usuário inexistente sem erro) e são trocadas sem que nenhum módulo perceba:

```ts
if (config.MONGO_URL) {
  preferences = await MongoPreferencesStore.connect(config.MONGO_URL, config.MONGO_DB);
} else {
  console.warn('MONGO_URL não definido: tema e plano premium ficam só em memória e somem ao reiniciar a API.');
  preferences = new MemoryPreferencesStore();
}
```

[`server.ts#L11-L16`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/server.ts#L11-L16)

As classes: [`preferences.ts#L54`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/preferences.ts#L54) e
[`preferences.ts#L113`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/preferences.ts#L113).

**Efeito:** os testes das rotas rodam com a implementação em memória, e o CI roda o teste do contrato também contra um
MongoDB de verdade (`MONGO_TEST_URL` no `lint.yml`).

## I: Segregação de interfaces

**Antes:** todo módulo recebia `PreferencesStore` inteiro. **Depois** ([#55](https://github.com/Cavalheiro07/revcode/pull/55)), três
interfaces pequenas:

```ts
export interface PreferencesStore extends PreferencesReader, PreferencesWriter, PreferencesEraser {
  close(): Promise<void>;
}

/** Leitura: o que o jogo precisa para escolher o idioma da correção e liberar os desafios extras. */
export interface PreferencesReader {
  get(userId: string): Promise<Preferences>;
}

/** Escrita: o que a própria pessoa muda na conta (tema, idioma e plano). */
export interface PreferencesWriter {
  setTheme(userId: string, theme: Theme): Promise<Preferences>;
  setLanguage(userId: string, language: Language): Promise<Preferences>;
  /** Assinatura simulada: não existe cobrança de verdade. */
  subscribe(userId: string, plan: Plan, now: Date): Promise<Preferences>;
  cancel(userId: string): Promise<Preferences>;
}

/** Limpeza: quando a conta deixa de existir, as preferências vão junto. */
export interface PreferencesEraser {
  remove(userId: string): Promise<void>;
```

[`preferences.ts#L24-L44`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/preferences.ts#L24-L44)

Cada módulo declara só a que usa. O desafio diário só lê; a exclusão de conta só apaga:

```ts
  const preferences: PreferencesReader = app.deps.preferences;
```

[`challenges.ts#L70`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/modules/challenges.ts#L70)

```ts
  const preferences: PreferencesEraser = app.deps.preferences;
```

[`account.ts#L11`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/modules/account.ts#L11)

O módulo de preferências lê e escreve, mas não apaga:

```ts
  const store: PreferencesReader & PreferencesWriter = app.deps.preferences;
```

[`preferences.ts#L18`](https://github.com/Cavalheiro07/revcode/blob/fa43ec2ab63fc089c1aaacc36482f4ba6fa41584/backend/src/modules/preferences.ts#L18)

**Efeito:** o compilador impede o módulo de desafios de alterar o plano de alguém.

## D: Inversão de dependência

`buildApp` recebe o que varia entre produção e teste como interface (`Clock`, `PreferencesStore`, `IaClient`). O
`PrismaClient` é a exceção assumida: é concreto, porque os testes usam um PostgreSQL de verdade
([ADR-0009](../adrs/0009-organizacao-interna-por-funcionalidade.md)):

```ts
export interface AppDeps {
  config: Config;
  prisma: PrismaClient;
  clock: Clock;
  /** Preferências por usuário (tema e premium), no MongoDB. */
  preferences: PreferencesStore;
  /** Cliente do serviço das IAs. */
  ia: IaClient;
}
```

[`app.ts#L31-L39`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/app.ts#L31-L39)

Quem escolhe as implementações é o `server.ts` em produção e o `test/helpers.ts` nos testes, que passa um relógio
controlável:

```ts
  const app = await buildApp({
    config,
    prisma,
    clock,
    preferences: new MemoryPreferencesStore(),
    ia: createIaClient(config),
  });
```

[`helpers.ts#L39-L45`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/test/helpers.ts#L39-L45)

**Efeito:** os testes viram o dia (sequência de dias), simulam o serviço das IAs fora do ar e rodam sem MongoDB, sem
mexer no código dos módulos.
