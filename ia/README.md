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
| `IA_MODELOS_REPO` | `kaggle:gustavocavalheiro07/revcode-modelos` | de onde baixar os modelos: `kaggle:dono/nome` ou `hf:usuario/nome` (ver abaixo). Vazio e sem modelos baixados, o contêiner sobe em modo de teste e avisa nos logs |
| `IA_ADMIN_TOKEN` | vazio | token das rotas de administração; o mesmo do backend |

Fora do Docker (Python 3.10+):

```bash
cd ia
pip install -r requirements.txt
python api.py --mock --datasets dados                   # modo de teste, porta 8000
python baixar_modelos.py --origem kaggle:gustavocavalheiro07/revcode-modelos --destino modelos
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
o contêiner baixa **sem login nem conta** (é o padrão de `IA_MODELOS_REPO` no `docker-compose.yml`).

| Modelo | Arquivo | Origem |
|---|---|---|
| IA 1: contexto | `contexto.gguf` | treino v3 (notebook `revcode-gguf` no Kaggle) |
| IA 2: solução | `solucao.gguf` | treino v3 |
| IA 3: injetora | `injetora.gguf` | a versão "sem ruído", a que melhor avaliou |

`IA_MODELOS_REPO` aceita `kaggle:dono/nome` (dataset público do Kaggle) ou `hf:usuario/nome` (repositório público de
modelos do Hugging Face), para quem quiser usar outra cópia. Os arquivos precisam ter os três nomes acima.

**Trocar um modelo** (um treino que avaliou melhor) é com quem tem login no Kaggle e acesso ao dataset: o login é o
`kaggle.json` (ou `KAGGLE_API_TOKEN`) gerado em https://www.kaggle.com/settings, pessoal, nunca no repositório nem no
`.env`. Numa pasta com os 3 `.gguf` e o `dataset-metadata.json` do dataset (`kaggle datasets metadata -p . gustavocavalheiro07/revcode-modelos`):

```bash
kaggle datasets version -p . -m "injetora nova"
python baixar_modelos.py --origem kaggle:gustavocavalheiro07/revcode-modelos --destino /tmp/teste-modelos
```

Quem já tinha baixado precisa apagar o volume (`docker volume rm backend_ia-modelos`) para baixar a versão nova.

## O que tem aqui

| Arquivo | Papel |
|---|---|
| `api.py` | API HTTP: fila, revisão, calendário, geração em segundo plano. Contrato no `API.md` do `revcode_datasets` |
| `subir.py` | sobe os 3 `llama-server` (um por modelo) e a API |
| `gerar.py` | o pipeline IA 1 → IA 2 → IA 3 → auditor |
| `validar.py`, `common.py`, `fontes.py` | o auditor: categorias, gabarito, execução limitada dos exemplos |
| `avaliar.py`, `exportar.py`, `treinar.py` | o que o gerador reaproveita do treino (formato das conversas, instruções de cada IA) |
| `baixar_modelos.py` | baixa os modelos (Kaggle ou Hugging Face, sem login), retomando downloads interrompidos |
| `dados/` | enunciados de treino (o gerador sorteia as características deles e descarta cópias) e uma amostra do teste para o modo `teste` |

Este é o subconjunto de produção do repositório `revcode_datasets`, onde ficam os datasets, o treino e os testes.
Mudanças no gerador ou no auditor devem ser feitas lá e copiadas para cá.
