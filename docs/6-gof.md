# 6. Padrões GoF

Três padrões, com os nomes e as categorias do [catálogo do Refactoring Guru](https://refactoring.guru/pt-br/design-patterns),
cada um aplicado onde resolvia um problema que o código tinha.

## Chain of Responsibility (comportamental)

**Problema.** Um desafio vindo do serviço das IAs só entra no jogo se passar por cinco regras (tem código, uma
categoria por linha, categorias conhecidas, de 3 a 6 linhas, linhas dentro do código). No Projeto Integrador elas eram
`if`s espalhados entre `convertFromIa` e uma função auxiliar que, ao mesmo tempo, agrupava as linhas, validava e
montava o gabarito, devolvendo ora a lista, ora a falha. Cada regra nova aumentava as duas funções.

**Código** ([#60](https://github.com/Cavalheiro07/revcode/pull/60)). Cada regra é uma classe que confere uma coisa e, se passa, entrega
para a próxima; a primeira que falha devolve o motivo, que aparece para o admin na fila:

```ts
abstract class ConversionCheck {
  private next: ConversionCheck | null = null;

  /** Liga a próxima verificação e a devolve, para encadear: a.setNext(b).setNext(c). */
  setNext(next: ConversionCheck): ConversionCheck {
    this.next = next;
    return next;
  }

  check(review: Review): string | null {
    return this.problem(review) ?? this.next?.check(review) ?? null;
  }

  protected abstract problem(review: Review): string | null;
}
```

[`ia-conversao.ts#L108-L122`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/lib/ia-conversao.ts#L108-L122)

```ts
const CHECKS = new HasCode();
CHECKS.setNext(new OneCategoryPerLine())
  .setNext(new KnownCategories())
  .setNext(new LineCountInRange())
  .setNext(new LinesInsideCode());
```

[`ia-conversao.ts#L168-L172`](https://github.com/Cavalheiro07/revcode/blob/d6d5cb891448654203c6139ac7528161536219c9/backend/src/lib/ia-conversao.ts#L168-L172)

```mermaid
classDiagram
    class ConversionCheck {
        <<abstract>>
        -next: ConversionCheck
        +setNext(next) ConversionCheck
        +check(review) string?
        #problem(review)* string?
    }
    ConversionCheck <|-- HasCode
    ConversionCheck <|-- OneCategoryPerLine
    ConversionCheck <|-- KnownCategories
    ConversionCheck <|-- LineCountInRange
    ConversionCheck <|-- LinesInsideCode
    ConversionCheck o-- ConversionCheck : next
```

**Benefício:** uma regra nova é uma classe e um `.setNext()`; a conversão ficou só com a montagem do desafio, e cada regra
tem seu caso de teste. **Custo:** cinco classes onde havia cinco `if`s, e quem lê precisa seguir a corrente para
saber a ordem.

## Strategy (comportamental)

**Problema.** O serviço das IAs baixa os modelos do Kaggle ou do Hugging Face. Cada serviço monta a URL e trata a
versão de um jeito (número da versão no Kaggle, commit ou tag no Hugging Face). A função `url_de` decidia com
`if servico == "kaggle"` e validava os dois formatos no mesmo lugar.

**Código** ([#58](https://github.com/Cavalheiro07/revcode/pull/58)). Uma estratégia por serviço, com a mesma interface
`url(arquivo)`; o resto do download não muda:

```python
class Origem(ABC):
    """Estratégia de download: cada serviço sabe montar a URL de um arquivo numa versão (padrão Strategy).

    O resto do download (tamanho remoto, retomada, conferência) não depende do serviço.
    """

    def __init__(self, repo: str, versao: str) -> None:
        if repo.count("/") != 1:
            raise ValueError(f"repositório inválido: {repo!r} (use dono/nome)")
        self.repo = repo
        self.versao = versao

    @abstractmethod
    def url(self, arquivo: str) -> str:
        """URL pública de download do arquivo, sem login."""
```

[`baixar_modelos.py#L43-L57`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/ia/baixar_modelos.py#L43-L57)

A escolha da estratégia pelo prefixo da origem é [`baixar_modelos.py#L88-L97`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/ia/baixar_modelos.py#L88-L97),
e o contexto que a usa é [`baixar_modelos.py#L113`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/ia/baixar_modelos.py#L113).

```mermaid
classDiagram
    class Origem {
        <<abstract>>
        +repo: str
        +versao: str
        +url(arquivo)* str
    }
    class OrigemKaggle {
        +url(arquivo) str
    }
    class OrigemHuggingFace {
        +url(arquivo) str
    }
    Origem <|-- OrigemKaggle
    Origem <|-- OrigemHuggingFace
    class baixar {
        <<função>>
        baixar(origem: Origem, arquivo, destino)
    }
    baixar ..> Origem : usa
    class origem_de {
        <<função>>
        escolhe a estratégia pelo prefixo
    }
    origem_de ..> Origem : cria
```

**Benefício:** um serviço novo é uma classe e uma entrada em `ORIGENS`; a origem inválida é recusada antes de apagar
qualquer arquivo; as estratégias têm testes sem rede. **Custo:** três classes para o que eram 10 linhas; com dois
serviços, o ganho é mais de organização do que de reúso.

## Adapter (estrutural)

**Problema.** O jogo precisa de "preferências do usuário" (tema, idioma, plano). A biblioteca do MongoDB fala em
documentos, `findOne` e `findOneAndUpdate` com `$set` e `upsert`. Os módulos do jogo não deveriam conhecer nada disso
([ADR-0002](../adrs/0002-postgres-e-mongodb.md)).

**Código** ([#12](https://github.com/Cavalheiro07/revcode/pull/12)). `MongoPreferencesStore` adapta a coleção do MongoDB à interface que o jogo espera:

```ts
export class MongoPreferencesStore implements PreferencesStore {
  private constructor(
    private readonly client: MongoClient,
    private readonly col: Collection<PreferencesDoc>,
  ) {}

  static async connect(url: string, dbName: string) {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 5_000 });
    await client.connect();
    return new MongoPreferencesStore(client, client.db(dbName).collection<PreferencesDoc>('preferences'));
  }

  private async upsert(userId: string, set: Partial<PreferencesDoc>) {
    const doc = await this.col.findOneAndUpdate(
      { _id: userId },
      { $set: { ...set, updatedAt: new Date() } },
      { upsert: true, returnDocument: 'after' },
    );
    return fromDoc(doc);
  }

  async get(userId: string) {
    return fromDoc(await this.col.findOne({ _id: userId }));
  }

  setTheme(userId: string, theme: Theme) {
    return this.upsert(userId, { theme });
```

[`preferences.ts#L113-L139`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/preferences.ts#L113-L139)

```mermaid
classDiagram
    class PreferencesStore {
        <<interface>>
        +get(userId)
        +setTheme(userId, theme)
        +subscribe(userId, plan, now)
        +remove(userId)
        +close()
    }
    class MongoPreferencesStore {
        -col: Collection~PreferencesDoc~
        -upsert(userId, set)
    }
    class Collection {
        <<biblioteca mongodb>>
        findOne()
        findOneAndUpdate()
        deleteOne()
    }
    PreferencesStore <|.. MongoPreferencesStore
    MongoPreferencesStore --> Collection : adapta
```

**Benefício:** trocar o MongoDB por outro banco é escrever outro adaptador, sem mexer nos módulos. **Custo:** uma
conversão a mais (`fromDoc`) entre o documento e o objeto do jogo.
