# ADR-0007: Versão dos modelos fixada no repositório

- **Status:** aceito; substitui o [ADR-0006](0006-modelos-num-dataset-publico.md)
- **Data:** 2026-11-27
- **PR que implementou:** [#54](https://github.com/Cavalheiro07/revcode/pull/54)

## Contexto

Com o ADR-0006, o contêiner baixava a versão mais recente do dataset de modelos. Ao publicar uma injetora melhor (a
versão 2 do dataset, com 68,2% de acerto exato contra 65,3% da anterior, na mesma validação), dois problemas
apareceram: o link sem versão do Kaggle continuou entregando a versão antiga por mais de 20 minutos, e quem já tinha
os modelos no volume nunca recebia a versão nova sem apagá-lo à mão.

## Decisão

Fixar a versão dos modelos na configuração versionada (`IA_MODELOS_REPO=kaggle:gustavocavalheiro07/revcode-modelos@2`)
e gravar no volume de onde os modelos vieram (`/modelos/.origem`). Quando a origem fixada muda, o contêiner baixa os
modelos de novo. Os dados de exemplo seguem a mesma regra (`IA_DADOS_REPO`, fixado em `@1`).

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Continuar com a versão mais recente | Mantém os dois problemas do contexto |
| Comparar o hash de cada arquivo a cada subida | O Kaggle não expõe o hash sem baixar o arquivo; baixar 5 GB a cada subida para conferir não compensa |
| Pedir para apagar o volume a cada troca | Depende de cada pessoa lembrar, e o erro é silencioso (roda o modelo antigo) |

## Consequências

**Positivas**

- Todo mundo roda exatamente os mesmos modelos, e trocar de modelo vira uma mudança revisável num PR.
- Quem já tinha o volume recebe a versão nova sozinho na próxima subida.

**Negativas**

- Publicar um modelo novo exige dois passos: a versão no Kaggle e o PR que muda o `@N`.
- Uma troca de versão baixa de novo os três arquivos (~5 GB), mesmo os que não mudaram.
