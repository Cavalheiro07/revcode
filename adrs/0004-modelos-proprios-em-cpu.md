# ADR-0004: Modelos treinados pelo grupo, servidos em CPU com llama.cpp

- **Status:** aceito
- **Data:** 2026-11-26
- **PR que implementou:** [#39](https://github.com/Cavalheiro07/revcode/pull/39)

## Contexto

No Projeto Integrador, toda IA do produto precisa ser treinada pelo grupo: o produto não pode chamar API de LLM. O
grupo treinou três adaptadores LoRA sobre o Qwen2.5-Coder-1.5B (no Kaggle, com GPU gratuita), mas não tem GPU para
servir os modelos. O jogo publica um desafio por dia, então gerar não precisa ser rápido, só caber numa máquina comum.

## Decisão

Cada adaptador é somado ao modelo base e convertido para **GGUF q8_0**, servido em **CPU** pelo `llama-server` do
llama.cpp (um processo por modelo, iniciados pelo `ia/subir.py`). A geração é **offline e em lote**: o admin pede N
desafios, eles vão para uma fila e são revisados antes de entrar no calendário.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| API de um LLM comercial | Proibido pela regra do Projeto Integrador |
| Servir em GPU na nuvem | Custo mensal sem orçamento para isso |
| Modelos maiores (3B a 7B) | O 3B empatou com o 1,5B na injetora (60% contra 58% de saídas exatas) com o dobro de memória e licença não comercial |
| Transformers + PyTorch em CPU | Mais lento e com mais memória que o llama.cpp com o modelo quantizado |

## Consequências

**Positivas**

- Roda num notebook com ~6 GB de RAM livres, sem conta nem custo.
- Gerar em lote e revisar antes combina com o jogo: o calendário é montado com dias de antecedência.

**Negativas**

- Cada desafio leva minutos e boa parte é descartada pelo auditor: ~12 aprovados por hora num Ryzen 5.
- Os modelos (~5 GB) ficam fora do git e precisam ser baixados (ver os ADRs 0006 e 0007).
