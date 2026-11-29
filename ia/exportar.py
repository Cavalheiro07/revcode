"""Exporta os 3 datasets para o formato de chat dos trainers (TRL, Unsloth, Axolotl).

Cada linha vira {"messages": [system, user, assistant], "meta": {...}}: o user é o
`input` do dataset e o assistant é o `output`. Também grava a lista de tokens
especiais, que o treinar.py acrescenta ao tokenizer:

- as marcações do dataset 3: ⟦categoria⟧ e ⟦duplicacao:N⟧ (erros de várias linhas);
- as tags de entrada: <cats>, </cats> (dataset 3) e <op>, <dif>, <formato>, <usa> (dataset 1).

Saída em <pasta>/: contexto|solucao|injetora.<split>.jsonl, injetora.gold.jsonl
(conjunto gold, só para avaliação) e tokens_especiais.json.

Uso:
    python exportar.py                      # lê saida/, grava saida/treino/
    python exportar.py --entrada saida --saida saida/treino
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from common import CATEGORIAS, SPLITS, caminho_split, configurar_console, escrever_jsonl, ler_jsonl

# Instrução fixa de cada tarefa (em inglês, como todo o conteúdo do jogo).
SISTEMA = {
    "contexto": (
        "You write short daily code-review challenges. Given the tags, write the problem statement "
        "in English, the function signature and short executable examples."
    ),
    "solucao": "Solve the problem with clean, correct and readable Python code.",
    "injetora": (
        "Rewrite the clean code the way a beginner would, adding exactly the clean-code problems "
        "listed in <cats> and nothing else, without changing its behavior. Put the marker "
        "⟦category⟧ at the end of each line that has a problem."
    ),
}
DATASETS = {"contexto": "dataset_contexto", "solucao": "dataset_solucao", "injetora": "dataset_injetora"}
TAGS_ENTRADA = ["<cats>", "</cats>", "<op>", "<dif>", "<formato>", "<usa>"]
# Erros de várias linhas (duplicação) levam o número do grupo; o maior visto no dataset é 6.
CATEGORIAS_COM_GRUPO = ["duplicacao"]
MAX_GRUPOS = 9
ARQUIVO_TOKENS = "tokens_especiais.json"


def tokens_especiais() -> list[str]:
    """Tokens que o tokenizer precisa ver como uma peça só."""
    marcas = [f"⟦{c}⟧" for c in CATEGORIAS]
    marcas += [f"⟦{c}:{n}⟧" for c in CATEGORIAS_COM_GRUPO for n in range(1, MAX_GRUPOS + 1)]
    return marcas + TAGS_ENTRADA


def para_chat(registro: dict, tarefa: str) -> dict:
    return {
        "messages": [
            {"role": "system", "content": SISTEMA[tarefa]},
            {"role": "user", "content": registro["input"]},
            {"role": "assistant", "content": registro["output"]},
        ],
        "meta": registro.get("meta", {}),
    }


def exportar(entrada: Path, saida: Path) -> dict[str, int]:
    """Converte o que existir em `entrada`; devolve quantos exemplos saíram por arquivo."""
    contagem = {}
    arquivos = [
        (tarefa, split, caminho_split(entrada / base, split))
        for tarefa, base in DATASETS.items()
        for split, _ in SPLITS
    ]
    arquivos.append(("injetora", "gold", caminho_split(entrada / DATASETS["injetora"], "revisado")))
    for tarefa, split, origem in arquivos:
        if origem.exists():
            nome = f"{tarefa}.{split}.jsonl"
            contagem[nome] = escrever_jsonl(saida / nome, (para_chat(r, tarefa) for r in ler_jsonl(origem)))
    (saida / ARQUIVO_TOKENS).write_text(json.dumps(tokens_especiais(), ensure_ascii=False, indent=1), encoding="utf-8")
    return contagem


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--entrada", default="saida", help="pasta com os dataset_*.jsonl")
    ap.add_argument("--saida", default="saida/treino")
    args = ap.parse_args()
    for nome, total in exportar(Path(args.entrada), Path(args.saida)).items():
        print(f"{total:>6}  {Path(args.saida) / nome}")
    print(f"{len(tokens_especiais())} tokens especiais -> {Path(args.saida) / ARQUIVO_TOKENS}")


if __name__ == "__main__":
    main()
