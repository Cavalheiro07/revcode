#!/bin/sh
# Sobe o serviço das IAs. IA_MODO=modelos (padrão): baixa os 3 modelos (dataset público do Kaggle) na primeira vez e sobe os
# 3 llama-server + a API (subir.py). IA_MODO=teste: só a API, com desafios prontos do dataset, sem modelos
# (para máquinas com pouca memória).
set -e
TOKEN_OPCAO=""
if [ -n "$IA_ADMIN_TOKEN" ]; then TOKEN_OPCAO="--token $IA_ADMIN_TOKEN"; fi

MODO="${IA_MODO:-modelos}"
# Dados de exemplo (enunciados do treino e desafios prontos do modo de teste): baixados uma vez para o
# volume, de um dataset público do Kaggle (ver ia/README.md).
DADOS=/modelos/dados
DADOS_REPO="${IA_DADOS_REPO:-kaggle:gustavocavalheiro07/revcode-dados@1}"
if [ ! -f "$DADOS/dataset_injetora.test.jsonl" ] || [ "$(cat "$DADOS/.origem" 2>/dev/null)" != "$DADOS_REPO" ]; then
  python baixar_modelos.py --origem "$DADOS_REPO" \
    --destino "$DADOS" --arquivos contexto.train.jsonl,dataset_injetora.test.jsonl,dataset_solucao.test.jsonl
fi

# Sem IA_MODELOS_REPO e sem modelos já baixados, não há de onde tirar os modelos: sobe em modo de teste avisando,
# em vez de falhar (ver ia/README.md, "Onde ficam os modelos").
if [ "$MODO" = "modelos" ] && [ -z "$IA_MODELOS_REPO" ] && [ ! -f /modelos/injetora.gguf ]; then
  echo "AVISO: IA_MODELOS_REPO não definido e nenhum modelo em /modelos: subindo em modo de teste (sem modelos)."
  echo "AVISO: para usar os modelos treinados, veja ia/README.md (Onde ficam os modelos)."
  MODO=teste
fi

if [ "$MODO" = "teste" ]; then
  exec python api.py --mock --host 0.0.0.0 --porta 8000 --datasets "$DADOS" --pasta /estado --fila /estado/fila.jsonl $TOKEN_OPCAO
fi

# Com os 3 modelos da mesma origem e versão já no volume, sobe sem depender da internet. Se a origem mudou (a
# versão fixada em IA_MODELOS_REPO passou de @2 para @3, por exemplo), baixa os modelos de novo (ADR-0007).
FALTA=""
for m in contexto solucao injetora; do [ -f "/modelos/$m.gguf" ] || FALTA=sim; done
[ "$(cat /modelos/.origem 2>/dev/null)" = "$IA_MODELOS_REPO" ] || FALTA=sim
if [ -n "$IA_MODELOS_REPO" ] && [ -n "$FALTA" ]; then
  python baixar_modelos.py --origem "$IA_MODELOS_REPO" --destino /modelos
fi
exec python subir.py --host 0.0.0.0 --porta 8000 --modelos /modelos --llama-server /opt/llama/llama-server \
  --dados-treino "$DADOS" --pasta /estado --fila /estado/fila.jsonl $TOKEN_OPCAO
