# RevCode: serviço das IAs

Os três modelos que geram os desafios, treinados pelo grupo (ajuste fino QLoRA do Qwen2.5-Coder-1.5B), e a API
que o backend usa para gerar e conferir desafios (`/api/admin/ia/*` no backend).

```
IA 1 (contexto: enunciado + exemplos)  →  IA 2 (4 soluções; os exemplos passam a ser os da maioria)
  →  IA 3 (injeta os problemas pedidos, com as linhas marcadas)  →  auditor (ruff, AST, black e testes)
  →  fila  →  o admin revisa no painel e importa como rascunho
```

O auditor é quem define o gabarito, nunca o modelo: desafio com qualquer dúvida, com problema fora do gabarito ou
que muda o comportamento do código limpo é descartado antes de chegar à fila.

## Rodar

Pelo `docker compose` do backend (é o jeito normal; ver o README da raiz). Na primeira subida o contêiner baixa os
modelos do Kaggle (~5 GB, uma vez só, sem login, para o volume `ia-modelos`). Precisa de ~6 GB de RAM livres e roda em
CPU: cada desafio leva alguns minutos e boa parte das tentativas é descartada pelo auditor, então gere com
antecedência.

| Variável | Padrão | Para quê |
|---|---|---|
| `IA_MODO` | `modelos` | `modelos`: os 3 modelos de verdade. `teste`: só a API, com desafios prontos do dataset (sem baixar nada, para máquinas com pouca memória) |
| `IA_MODELOS_REPO` | `kaggle:gustavocavalheiro07/revcode-modelos@2` | de onde baixar os modelos: `kaggle:dono/nome[@versão]` ou `hf:usuario/nome[@revisão]` (ver abaixo). Vazio e sem modelos baixados, o contêiner sobe em modo de teste e avisa nos logs |
| `IA_ADMIN_TOKEN` | vazio | token das rotas de administração; o mesmo do backend |

Fora do Docker (Python 3.10+):

```bash
cd ia
pip install -r requirements.txt
python api.py --mock --datasets dados                   # modo de teste, porta 8000
python baixar_modelos.py --origem kaggle:gustavocavalheiro07/revcode-modelos@2 --destino modelos
python subir.py --modelos modelos --llama-server <caminho do llama-server> --dados-treino dados
```

O `llama-server` vem do [llama.cpp](https://github.com/ggml-org/llama.cpp/releases) (build `b11717`, o mesmo da imagem).

## Dados de exemplo

O gerador sorteia as características dos enunciados a partir dos enunciados de treino, e o modo de teste serve desafios prontos. Esses arquivos
(`contexto.train.jsonl`, `dataset_injetora.test.jsonl`, `dataset_solucao.test.jsonl`) vêm do dataset público do Kaggle
[`gustavocavalheiro07/revcode-dados`](https://www.kaggle.com/datasets/gustavocavalheiro07/revcode-dados) e são baixados uma vez,
sem login, para o volume dos modelos. Eles derivam do Project CodeNet (IBM), do APPS e do MBPP (Google), com as licenças citadas
no dataset. Para usar outra cópia, defina `IA_DADOS_REPO`.

## Onde ficam os modelos

Os modelos (3 arquivos `.gguf` de ~1,6 GB) não cabem no git. Eles ficam no dataset **público** do Kaggle
[`gustavocavalheiro07/revcode-modelos`](https://www.kaggle.com/datasets/gustavocavalheiro07/revcode-modelos), de onde
o contêiner baixa **sem login nem conta**.

| Versão do dataset | Data | Contexto e solução | Injetora |
|---|---|---|---|
| 1 | 19/10/2026 | treino v3 | a "sem ruído" (65,3% de acerto exato na validação) |
| **2** (em uso) | 20/11/2026 | treino v3 (iguais à versão 1) | treinada com o dataset de 20/10 (68,2% na mesma validação) |

A versão usada fica fixada em `IA_MODELOS_REPO` (`...revcode-modelos@2`, ver o
[ADR-0007](../adrs/0007-versao-fixa-dos-modelos.md)). A origem aceita `kaggle:dono/nome[@número]` ou
`hf:usuario/nome[@revisão]`; os arquivos precisam se chamar `contexto.gguf`, `solucao.gguf` e `injetora.gguf`.

**Trocar um modelo** é com quem tem login no Kaggle e acesso ao dataset (o `kaggle.json` de
https://www.kaggle.com/settings, pessoal, nunca no repositório). Numa pasta com os 3 `.gguf` e o
`dataset-metadata.json` do dataset:

```bash
kaggle datasets version -p . -m "injetora nova"
python baixar_modelos.py --origem kaggle:gustavocavalheiro07/revcode-modelos@3 --destino /tmp/teste-modelos
```

Depois, um PR troca `@2` por `@3` em `IA_MODELOS_REPO` (nos dois `docker-compose`) e acrescenta a linha na tabela.
Não é preciso apagar volume: o contêiner grava de onde baixou (`/modelos/.origem`) e baixa de novo quando a origem
muda.

## O que tem aqui

| Arquivo | Papel |
|---|---|
| `api.py` | API HTTP: fila, revisão, calendário, geração em segundo plano. Contrato no `API.md` do `revcode_datasets` |
| `subir.py` | sobe os 3 `llama-server` (um por modelo) e a API |
| `gerar.py` | o pipeline IA 1 → IA 2 → IA 3 → auditor |
| `validar.py`, `common.py`, `fontes.py` | o auditor: categorias, gabarito, execução limitada dos exemplos |
| `avaliar.py`, `exportar.py`, `treinar.py` | o que o gerador reaproveita do treino (formato das conversas, instruções de cada IA) |
| `baixar_modelos.py` | baixa os modelos e os dados de exemplo (Kaggle ou Hugging Face, sem login) na versão fixada, retomando downloads interrompidos |

Este é o subconjunto de produção do repositório `revcode_datasets`, onde ficam os datasets, o treino e os testes.
Mudanças no gerador ou no auditor devem ser feitas lá e copiadas para cá.
