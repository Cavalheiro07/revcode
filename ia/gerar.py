"""Gerador de desafios: IA 1 -> IA 2 (com consenso) -> IA 3 -> auditor -> fila de revisão humana.

Conversa com os 3 modelos pela API compatível com a OpenAI do `llama-server` (llama.cpp),
só com a biblioteca padrão. Cada tentativa:

  1. sorteia tags do treino (dataset 1) e a IA 1 escreve o contexto (enunciado + exemplos);
     sai o contexto sem exemplos executáveis, fora do formato ou copiado do treino;
  2. a IA 2 gera --amostras soluções (1 gulosa + sorteadas); as saídas dos exemplos passam a
     ser as que a maioria produz (validar.exemplos_por_consenso) e fica a 1ª solução que
     concorda e é limpa (validar_solucao); sai o contexto cujos exemplos, já corrigidos, são
     triviais (validar.exemplos_triviais: toda saída repete a entrada ou é sempre a mesma);
  3. sorteia de 3 a 5 categorias ativas e a IA 3 injeta os erros (até --tentativas-injecao);
  4. auditar_desafio(): teste diferencial nos exemplos, declarado == encontrado, sem dúvida,
     3 a 6 categorias. O gabarito é o do auditor, nunca o do modelo.

Os aprovados vão para a fila (--saida). Nenhum é publicado sem revisão humana (regra 6).

Subir os modelos (gerados pelo mesclar.py), um por porta:
    llama-server -m modelos/contexto.gguf --port 8081 -c 4096
    llama-server -m modelos/solucao.gguf  --port 8082 -c 4096
    llama-server -m modelos/injetora.gguf --port 8083 -c 4096
Uso:
    python gerar.py --quantidade 5
ATENÇÃO: executa o código gerado (limites de executar(), que não são um sandbox).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import time
import urllib.request
from collections import Counter
from pathlib import Path

from avaliar import avaliar_contexto, chave_de_copia, ler_chat, sem_cercas
from common import CATEGORIAS, configurar_console, entrada_injetora, impressao_digital
from exportar import SISTEMA
from validar import (
    APROVADO,
    DESCARTADO,
    REVISAO_OBRIGATORIA,
    auditar_desafio,
    exemplos_do_contexto,
    exemplos_por_consenso,
    exemplos_triviais,
    validar_solucao,
)

URLS_PADRAO = {
    "contexto": "http://127.0.0.1:8081",
    "solucao": "http://127.0.0.1:8082",
    "injetora": "http://127.0.0.1:8083",
}
MAX_TOKENS = 1024
TIMEOUT_HTTP = 600  # segundos: em CPU, uma resposta longa leva minutos
TEMPERATURA_CONTEXTO = 0.8  # variedade: as mesmas tags não podem dar sempre o mesmo problema
TEMPERATURA_AMOSTRAS = 0.8
TEMPERATURA_REPETICAO = 0.7  # novas tentativas da injetora (a primeira é gulosa)
AMOSTRAS_SOLUCAO = 4
TENTATIVAS_INJECAO = 3
# multiplas_responsabilidades não é detectada pelo auditor: fica fora até haver revisão dedicada.
CATEGORIAS_ATIVAS = [c for c in CATEGORIAS if c != "multiplas_responsabilidades"]
# Quantas categorias pedir (regra 2: 3 a 6); o treino tem 78% de exemplos com 3.
QUANTIDADE_CATEGORIAS = {3: 0.7, 4: 0.25, 5: 0.05}
MAX_SEMENTE = 2**31 - 1
# 3 dos 4 primeiros desafios reais com exemplos corrigidos pelo consenso tinham o enunciado incoerente (o texto
# citava a saída antiga, ou pedia outra coisa): o consenso conserta os asserts, não a prosa.
AVISO_EXEMPLOS_CORRIGIDOS = (
    "The examples were corrected by the solutions' consensus: check that the statement text "
    "does not mention different outputs or ask for something else."
)


def cliente_http(urls: dict[str, str]):
    """modelo(tarefa, mensagem, temperatura, semente) -> texto, via /v1/chat/completions."""

    def modelo(tarefa: str, mensagem: str, temperatura: float, semente: int) -> str:
        corpo = {
            "messages": [{"role": "system", "content": SISTEMA[tarefa]}, {"role": "user", "content": mensagem}],
            "temperature": temperatura,
            "max_tokens": MAX_TOKENS,
            "seed": semente,
        }
        pedido = urllib.request.Request(
            f"{urls[tarefa].rstrip('/')}/v1/chat/completions",
            data=json.dumps(corpo).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(pedido, timeout=TIMEOUT_HTTP) as resposta:  # noqa: S310 (URL local, da CLI)
            return json.load(resposta)["choices"][0]["message"]["content"]

    return modelo


def _semente(rng: random.Random) -> int:
    return rng.randint(0, MAX_SEMENTE)


def escrever_contexto(modelo, tags: str, rng: random.Random, copias: set[str]) -> tuple[str | None, str]:
    """(contexto, motivo do descarte)."""
    contexto = modelo("contexto", tags, TEMPERATURA_CONTEXTO, _semente(rng))
    avaliacao = avaliar_contexto(tags, contexto, "", copias)
    if not avaliacao["valido"]:
        return None, "contexto_invalido"
    if avaliacao["copiado_do_treino"]:
        return None, "contexto_copiado"
    return contexto, ""


def resolver(modelo, contexto: str, rng: random.Random, amostras: int) -> tuple[tuple[str, str] | None, str]:
    """((contexto com exemplos corrigidos, solução limpa), motivo do descarte)."""
    solucoes = [sem_cercas(modelo("solucao", contexto, 0.0, _semente(rng)))]
    solucoes += [
        sem_cercas(modelo("solucao", contexto, TEMPERATURA_AMOSTRAS, _semente(rng))) for _ in range(amostras - 1)
    ]
    consenso = exemplos_por_consenso(contexto, solucoes)
    if consenso is None:
        return None, "sem_consenso"
    corrigido, concordam = consenso
    for i in concordam:
        resultado = validar_solucao(corrigido, solucoes[i])
        if resultado.status == APROVADO:
            return (corrigido, resultado.codigo), ""
    return None, "solucao_nao_limpa"


def sortear_categorias(rng: random.Random, ativas: list[str]) -> list[str]:
    quantidades, pesos = zip(*QUANTIDADE_CATEGORIAS.items(), strict=True)
    k = min(rng.choices(quantidades, pesos)[0], len(ativas))
    return sorted(rng.sample(ativas, k))


def injetar(modelo, contexto: str, limpo: str, pedidas: list[str], rng: random.Random, tentativas: int):
    """(Resultado do auditor, motivo do último descarte). A 1ª tentativa é gulosa."""
    motivo = "injecao_sem_tentativa"
    for tentativa in range(tentativas):
        temperatura = 0.0 if tentativa == 0 else TEMPERATURA_REPETICAO
        resultado = auditar_desafio(
            contexto, limpo, modelo("injetora", entrada_injetora(limpo, pedidas), temperatura, _semente(rng))
        )
        if resultado.status != DESCARTADO:
            return resultado, ""
        motivo = f"injecao_{resultado.motivo.split(':')[0]}"
    return None, motivo


def gerar_desafio(
    modelo,
    tags: str,
    rng: random.Random,
    copias: set[str],
    ativas: list[str],
    amostras: int = AMOSTRAS_SOLUCAO,
    tentativas: int = TENTATIVAS_INJECAO,
) -> tuple[dict | None, str]:
    """Uma tentativa completa: (desafio para a fila, motivo do descarte)."""
    contexto, motivo = escrever_contexto(modelo, tags, rng, copias)
    if contexto is None:
        return None, motivo
    resolvido, motivo = resolver(modelo, contexto, rng, amostras)
    if resolvido is None:
        return None, motivo
    corrigido, limpo = resolvido
    # Depois do consenso, as saídas são as definitivas: exemplos triviais deixariam o teste diferencial cego.
    trivial = exemplos_triviais(exemplos_do_contexto(corrigido))
    if trivial:
        return None, f"exemplos_triviais_{trivial}"
    pedidas = sortear_categorias(rng, ativas)
    resultado, motivo = injetar(modelo, corrigido, limpo, pedidas, rng, tentativas)
    if resultado is None:
        return None, motivo
    categorias = sorted({g["categoria"] for g in resultado.gabarito})
    return {
        "id": hashlib.sha1((corrigido + resultado.codigo).encode()).hexdigest()[:12],
        # aprovado pelo auditor ou revisao_obrigatoria; os dois exigem humano (regra 6)
        "status": REVISAO_OBRIGATORIA if corrigido != contexto else resultado.status,
        "contexto": corrigido,
        "codigo_limpo": limpo,
        "codigo_exibido": resultado.codigo,
        "categorias": categorias,
        "gabarito": resultado.gabarito,
        "sugestoes": resultado.sugestoes,
        "meta": {
            "tags": tags,
            "pedidas": pedidas,
            "exemplos_corrigidos": corrigido != contexto,
            "atencao": AVISO_EXEMPLOS_CORRIGIDOS if corrigido != contexto else "",
            "criado_em": time.strftime("%Y-%m-%d %H:%M:%S"),
        },
    }, ""


def _ja_na_fila(saida: Path) -> tuple[set[str], set[str]]:
    """(enunciados, códigos limpos) que já estão na fila, para não repetir desafio."""
    if not saida.exists():
        return set(), set()
    desafios = [json.loads(linha) for linha in saida.read_text(encoding="utf-8").splitlines() if linha.strip()]
    return ({chave_de_copia(d["contexto"]) for d in desafios}, {impressao_digital(d["codigo_limpo"]) for d in desafios})


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quantidade", type=int, default=1, help="desafios aprovados a produzir")
    ap.add_argument("--max-tentativas", type=int, default=100)
    ap.add_argument("--dados", default="saida/treino", help="pasta do exportar.py (tags e enunciados do treino)")
    ap.add_argument("--formatos", default="funcao", help="formatos pedidos à IA 1: funcao,script,classe")
    ap.add_argument("--categorias", default=",".join(CATEGORIAS_ATIVAS), help="categorias que podem ser pedidas")
    ap.add_argument("--amostras", type=int, default=AMOSTRAS_SOLUCAO, help="soluções da IA 2 para o consenso")
    ap.add_argument("--tentativas-injecao", type=int, default=TENTATIVAS_INJECAO)
    for tarefa, url in URLS_PADRAO.items():
        ap.add_argument(f"--url-{tarefa}", default=url)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--saida", default="saida/desafios/fila.jsonl")
    args = ap.parse_args()

    treino = ler_chat(Path(args.dados) / "contexto.train.jsonl", None)
    formatos = set(args.formatos.split(","))
    tags = [
        r["messages"][1]["content"]
        for r in treino
        if any(f"<formato>{f}" in r["messages"][1]["content"] for f in formatos)
    ]
    copias = {chave_de_copia(r["messages"][2]["content"]) for r in treino}
    saida = Path(args.saida)
    saida.parent.mkdir(parents=True, exist_ok=True)
    enunciados, codigos = _ja_na_fila(saida)
    modelo = cliente_http({t: getattr(args, f"url_{t}") for t in URLS_PADRAO})
    rng, stats, aprovados = random.Random(args.seed), Counter(), 0
    ativas = args.categorias.split(",")

    for tentativa in range(1, args.max_tentativas + 1):
        desafio, motivo = gerar_desafio(
            modelo, rng.choice(tags), rng, copias | enunciados, ativas, args.amostras, args.tentativas_injecao
        )
        if desafio and impressao_digital(desafio["codigo_limpo"]) in codigos:
            desafio, motivo = None, "repetido_na_fila"
        stats[motivo or "ok"] += 1
        if desafio:
            with saida.open("a", encoding="utf-8") as arquivo:
                arquivo.write(json.dumps(desafio, ensure_ascii=False) + "\n")
            enunciados.add(chave_de_copia(desafio["contexto"]))
            codigos.add(impressao_digital(desafio["codigo_limpo"]))
            aprovados += 1
            print(f"[{tentativa}] desafio {desafio['id']}: {', '.join(desafio['categorias'])}", flush=True)
        else:
            print(f"[{tentativa}] descartado: {motivo}", flush=True)
        if aprovados >= args.quantidade:
            break
    print(f"\n{aprovados} desafio(s) na fila {saida} | tentativas: {dict(stats.most_common())}")


if __name__ == "__main__":
    main()
