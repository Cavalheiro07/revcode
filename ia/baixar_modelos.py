"""Baixa os 3 modelos treinados (GGUF), ou outros arquivos de um dataset público, se ainda não estiverem na
pasta.

    python baixar_modelos.py --origem kaggle:gustavocavalheiro07/revcode-modelos@2 --destino modelos
    python baixar_modelos.py --origem hf:usuario/revcode-modelos --destino modelos

A origem é um dataset público do Kaggle (kaggle:dono/nome) ou um repositório de modelos público do Hugging Face
(hf:usuario/nome; sem prefixo também vale Hugging Face). Os dois baixam sem login. O sufixo @versao fixa a
versão (no Kaggle, o número da versão do dataset; no Hugging Face, um commit, tag ou branch): sem ele, vale a
mais recente.

A origem baixada fica gravada em <destino>/.origem. Se ela mudar (por exemplo, a versão fixada no docker compose
passou de @2 para @3), os arquivos são baixados de novo; com a mesma origem, os arquivos completos são mantidos.

Só com a biblioteca padrão. Retoma downloads interrompidos (cabeçalho Range) e confere o tamanho de cada arquivo
com o total que o servidor informa: um arquivo pela metade nunca é tratado como pronto.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

MODELOS = ("contexto.gguf", "solucao.gguf", "injetora.gguf")
ARQUIVO_ORIGEM = ".origem"
URLS = {
    "kaggle": "https://www.kaggle.com/api/v1/datasets/download/{repo}/{arquivo}",
    "hf": "https://huggingface.co/{repo}/resolve/{versao}/{arquivo}",
}
VERSAO_KAGGLE = "?datasetVersionNumber={versao}"
VERSAO_PADRAO_HF = "main"
TENTATIVAS = 20
ESPERA = 5  # segundos entre tentativas
BLOCO = 1 << 20
TIMEOUT = 60
HTTP_PARCIAL = 206
CONTENT_RANGE_RE = re.compile(r"bytes \d+-\d+/(\d+)")


def url_de(origem: str, arquivo: str) -> str:
    servico, _, repo = origem.partition(":") if ":" in origem else ("hf", "", origem)
    repo, _, versao = repo.partition("@")
    if servico not in URLS or repo.count("/") != 1 or (servico == "kaggle" and versao and not versao.isdigit()):
        raise SystemExit(f"origem inválida: {origem!r} (use kaggle:dono/nome[@número] ou hf:usuario/nome[@revisão])")
    if servico == "kaggle":
        sufixo = VERSAO_KAGGLE.format(versao=versao) if versao else ""
        return URLS["kaggle"].format(repo=repo, arquivo=arquivo) + sufixo
    return URLS["hf"].format(repo=repo, arquivo=arquivo, versao=versao or VERSAO_PADRAO_HF)


def tamanho_remoto(url: str) -> int:
    """Total do arquivo pelo Content-Range de um pedido de 1 byte (os dois serviços respondem 206 com ele)."""
    pedido = urllib.request.Request(url, headers={"Range": "bytes=0-0"})
    try:
        with urllib.request.urlopen(pedido, timeout=TIMEOUT) as resposta:
            achado = CONTENT_RANGE_RE.match(resposta.headers.get("Content-Range", ""))
    except urllib.error.HTTPError as erro:
        raise SystemExit(f"{url}: o servidor respondeu {erro.code} (o arquivo existe e é público?)") from erro
    if not achado:
        raise SystemExit(f"{url}: o servidor não informou o tamanho do arquivo")
    return int(achado.group(1))


def baixar(origem: str, arquivo: str, destino: Path) -> None:
    url = url_de(origem, arquivo)
    total = tamanho_remoto(url)
    final = destino / arquivo
    if final.exists() and final.stat().st_size == total:
        print(f"{arquivo}: já está aqui ({total / 1e9:.1f} GB)", flush=True)
        return
    parcial = destino / f"{arquivo}.parcial"
    for tentativa in range(1, TENTATIVAS + 1):
        ja = parcial.stat().st_size if parcial.exists() else 0
        if ja >= total:
            break
        pedido = urllib.request.Request(url, headers={"Range": f"bytes={ja}-"})
        try:
            with urllib.request.urlopen(pedido, timeout=TIMEOUT) as resposta, parcial.open("ab") as saida:
                if ja and resposta.status != HTTP_PARCIAL:  # o servidor ignorou o Range: recomeça do zero
                    saida.truncate(0)
                while bloco := resposta.read(BLOCO):
                    saida.write(bloco)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as erro:
            print(f"{arquivo}: conexão caiu ({erro}); tentativa {tentativa}/{TENTATIVAS}", flush=True)
            time.sleep(ESPERA)
        print(f"{arquivo}: {parcial.stat().st_size / 1e6:.0f} de {total / 1e6:.0f} MB", flush=True)
    if not parcial.exists() or parcial.stat().st_size != total:
        raise SystemExit(f"{arquivo}: o download não completou")
    os.replace(parcial, final)
    print(f"{arquivo}: pronto", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        "--origem",
        default=os.environ.get("IA_MODELOS_REPO", ""),
        help="kaggle:dono/nome ou hf:usuario/nome (padrão: IA_MODELOS_REPO)",
    )
    ap.add_argument("--destino", default="modelos")
    ap.add_argument(
        "--arquivos", default=",".join(MODELOS), help="arquivos a baixar, separados por vírgula (padrão: os 3 modelos)"
    )
    args = ap.parse_args()
    if not args.origem:
        raise SystemExit("informe a origem dos modelos (--origem ou IA_MODELOS_REPO)")
    destino = Path(args.destino)
    destino.mkdir(parents=True, exist_ok=True)
    arquivos = args.arquivos.split(",")
    registro = destino / ARQUIVO_ORIGEM
    anterior = registro.read_text(encoding="utf-8").strip() if registro.exists() else ""
    if anterior != args.origem:
        # Outra origem ou versão: os arquivos daqui podem ser de outro modelo, mesmo com o mesmo tamanho.
        print(f"origem: {anterior or '(nenhuma)'} -> {args.origem}", flush=True)
        registro.unlink(missing_ok=True)
        for arquivo in arquivos:
            (destino / arquivo).unlink(missing_ok=True)
            (destino / f"{arquivo}.parcial").unlink(missing_ok=True)
    for arquivo in arquivos:
        baixar(args.origem, arquivo, destino)
    registro.write_text(args.origem + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
