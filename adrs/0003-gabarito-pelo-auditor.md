# ADR-0003: O gabarito vem do auditor determinístico, não do modelo

- **Status:** aceito
- **Data:** 2026-11-25
- **PR que implementou:** [#10](https://github.com/Cavalheiro07/revcode/pull/10) e [#13](https://github.com/Cavalheiro07/revcode/pull/13)

## Contexto

Todos os jogadores recebem o mesmo desafio no mesmo dia e a sequência de dias depende de acertar. Se o gabarito
listar um problema que não existe, ou deixar de listar um que existe, quem marcou certo perde pontos. A IA 3 (a
injetora) escreve o código com problemas e marca as linhas, mas acerta a saída exata em ~51% dos casos de teste:
confiar nas marcações do modelo publicaria gabaritos errados.

## Decisão

O gabarito de todo desafio é o que o **auditor** (`ia/common.py` e `ia/validar.py`: ruff, análise da AST, black e
testes) encontra no código, nunca o que o modelo marcou. O desafio só vai para a fila do admin se o que o modelo
declarou for igual ao que o auditor encontrou, sem caso duvidoso, com 3 a 6 problemas e com o código problemático
passando nos mesmos exemplos do código limpo. Mesmo assim, **um humano revisa** cada desafio antes de publicar.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Usar as marcações do modelo como gabarito | Erra em cerca de metade das saídas; o erro chegaria ao jogador |
| Um LLM como juiz do gabarito | A regra do Projeto Integrador proíbe API de LLM no produto, e um juiz também erra |
| Só revisão humana, sem auditor | O revisor deixaria passar problemas que uma ferramenta acha sempre (import sem uso, `== True`) |

## Consequências

**Positivas**

- O critério é o mesmo nos dados de treino e em produção: o que conta é o que o auditor detecta.
- Na dúvida, o desafio é descartado: o jogador nunca é punido por uma marcação defensável.

**Negativas**

- A maioria das tentativas é descartada (2 aprovadas em 24 na primeira geração real): a geração é lenta e precisa
  ser feita com antecedência.
- Categorias que o auditor não detecta (como múltiplas responsabilidades) ficam fora do jogo.
