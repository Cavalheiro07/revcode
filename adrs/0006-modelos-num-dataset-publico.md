# ADR-0006: Modelos de IA num dataset público, na versão mais recente

- **Status:** substituído pelo [ADR-0007](0007-versao-fixa-dos-modelos.md)
- **Data:** 2026-11-26
- **PR que implementou:** [#42](https://github.com/Cavalheiro07/revcode/pull/42)

## Contexto

Os três modelos treinados pelo grupo (arquivos GGUF de ~1,6 GB cada) não cabem no git, e quem roda o projeto
precisa deles sem criar conta em lugar nenhum. O serviço das IAs roda em contêiner e precisa encontrar os modelos na
primeira subida.

## Decisão

Publicar os modelos num dataset público do Kaggle e fazer o contêiner baixá-los na primeira subida, sem login,
sempre na versão mais recente do dataset (`IA_MODELOS_REPO=kaggle:gustavocavalheiro07/revcode-modelos`).

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Git LFS no próprio repositório | A cota gratuita de armazenamento e banda do GitHub não comporta ~5 GB por clone |
| Hugging Face Hub | Exige login para publicar, que o grupo não conseguiu fazer no ambiente disponível; continua suportado como origem alternativa (`hf:usuario/nome`) |
| Cada pessoa treinar os modelos | Horas de GPU por pessoa e resultados diferentes entre as máquinas |

## Consequências

**Positivas**

- Quem clona o projeto roda as IAs com `docker compose up`, sem conta nem token.
- O download é retomável e conferido pelo tamanho de cada arquivo.

**Negativas**

- Quem já tem os modelos no volume não recebe uma versão nova sozinho: o contêiner só baixa o que falta.
- Sem versão fixa, duas máquinas podem rodar modelos diferentes se o dataset ganhar uma versão nova entre uma
  subida e outra.
