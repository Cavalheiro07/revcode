# 2. Atributos de qualidade

Os três atributos mais importantes para o RevCode, com os nomes da ISO/IEC 25010:2023 (livro, seção 2.3), e o
trade-off assumido (seção 2.4).

## 1. Adequação funcional: correção funcional do gabarito

**Por que ele, e não outro.** Todos os jogadores jogam o mesmo desafio e a sequência de dias depende de acertar: um
gabarito errado pune quem acertou e tira o sentido do jogo. Desempenho, por exemplo, pesa pouco aqui: é um desafio por
dia e poucos acessos simultâneos.

**Decisões:** [ADR-0003](../adrs/0003-gabarito-pelo-auditor.md) (o gabarito vem do auditor, com revisão humana) e
[ADR-0011](../adrs/0011-tempo-limite-sem-nova-tentativa.md) (a importação confere de novo as regras do jogo).

```ts
const CHECKS = new HasCode();
CHECKS.setNext(new OneCategoryPerLine())
  .setNext(new KnownCategories())
  .setNext(new LineCountInRange())
  .setNext(new LinesInsideCode());
```

[`ia-conversao.ts#L168-L172`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/lib/ia-conversao.ts#L168-L172)

Todo desafio importado entra como rascunho, e só um humano publica:

```ts
            data: { ...fields, status: 'DRAFT', answers: { create: answers } },
```

[`admin-ia.ts#L127`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/modules/admin-ia.ts#L127)

**Medida:** nenhum desafio com mais de uma categoria por linha ou fora da faixa de 3 a 6 linhas é importado (um
teste por regra em `ia-conversao.test.ts`); nenhum envio duplicado do mesmo jogador
(garantido pelo banco: [`schema.prisma#L125`](https://github.com/Cavalheiro07/revcode/blob/f02249faa692c3233f35dbfbb363c753326e8db2/backend/prisma/schema.prisma#L125)).

## 2. Manutenibilidade: modularidade e testabilidade

**Por que ele, e não outro.** Seis pessoas mudam o código em paralelo durante o semestre, e cada mudança precisa ser
conferida sem subir o serviço das IAs nem esperar o dia virar. Portabilidade, por exemplo, já está resolvida pelo
Docker e não guia o desenho do código.

**Decisões:** [ADR-0009](../adrs/0009-organizacao-interna-por-funcionalidade.md) (módulos por funcionalidade e
composição num ponto só) e [ADR-0005](../adrs/0005-fluxo-de-contribuicao.md) (CI obrigatório). As dependências entram
por parâmetro:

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

**Medida:** o CI de todo PR roda lint, tipos e os testes do backend em poucos minutos; a refatoração do admin
([#49](https://github.com/Cavalheiro07/revcode/pull/49)) mexeu em 4 arquivos e não mudou nenhum teste.

## 3. Confiabilidade: disponibilidade e tolerância a falhas

**Por que ele, e não outro.** O serviço das IAs roda em CPU, reinicia e pode ficar sem memória. O jogo não pode cair
por causa dele, e uma falha de segundos não deve virar erro para o admin. Segurança importa (senhas com bcrypt, JWT,
limite de tentativas), mas não exigiu nenhuma decisão de arquitetura própria.

**Decisões:** [ADR-0001](../adrs/0001-monolito-modular-e-servico-de-ia.md) (as IAs num serviço separado, usado só
pelo admin), [ADR-0011](../adrs/0011-tempo-limite-sem-nova-tentativa.md) (tempo limite e nova tentativa) e
[ADR-0007](../adrs/0007-versao-fixa-dos-modelos.md) (o contêiner sobe sem internet quando já tem os modelos). Sem
`MONGO_URL` configurado, a API sobe com as preferências em memória:

```ts
if (config.MONGO_URL) {
  preferences = await MongoPreferencesStore.connect(config.MONGO_URL, config.MONGO_DB);
} else {
  console.warn('MONGO_URL não definido: tema e plano premium ficam só em memória e somem ao reiniciar a API.');
  preferences = new MemoryPreferencesStore();
}
```

[`server.ts#L11-L16`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/server.ts#L11-L16)

**Medida:** com o contêiner das IAs parado, `GET /api/daily` respondeu 200 em 13 ms (medido em 30/11/2026); duas
respostas 503 seguidas do serviço não chegam ao admin (testes em [`ia.test.ts#L87`](https://github.com/Cavalheiro07/revcode/blob/76523a78c85aca57763c97f067bafae873831d69/backend/test/ia.test.ts#L87)).

**Limite conhecido:** isso vale para o serviço das IAs, não para o MongoDB. Com o MongoDB configurado e fora do ar, a
API não sobe e o desafio do dia responde 500 depois de 5 s, porque o plano e o idioma são lidos dele.

## Trade-off assumido: adequação funcional acima da eficiência da geração

Descartar todo desafio com qualquer dúvida e exigir revisão humana deixa a geração **lenta**: na primeira geração
real, 2 desafios aprovados em 24 tentativas ([outras medições](operacao.md)). O grupo piorou de propósito a **eficiência de
desempenho** da geração para ganhar a correção do gabarito. Funciona porque o jogo publica um desafio por dia: basta
gerar em lote com antecedência e manter um estoque. Um segundo trade-off, menor: rodar os modelos em CPU troca
desempenho por custo zero ([ADR-0004](../adrs/0004-modelos-proprios-em-cpu.md)).
