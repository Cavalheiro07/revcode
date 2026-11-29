"""Sobe o RevCode em modo real com um comando: os 3 `llama-server` (um por IA) e a API.

    python subir.py                                  # modelos/*.gguf, API em http://127.0.0.1:8000
    python subir.py --llama-server C:/llama.cpp/llama-server.exe --token segredo

O llama-server é procurado em --llama-server, em ferramentas/llama.cpp/ e no PATH. Cada modelo
recebe uma parte das threads da CPU; a API só começa a aceitar pedidos depois que os 3
responderem no /health (ler um GGUF de 1,6 GB leva alguns segundos). Os logs dos modelos ficam
em saida/logs/llama_<tarefa>.log. Ctrl+C derruba tudo.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import time
from argparse import Namespace
from pathlib import Path

from api import FILA_PADRAO, MODELO_OK, PASTA_DADOS, PORTA_PADRAO, VERSAO, criar_servidor, estado_modelo
from common import configurar_console

TAREFAS = ("contexto", "solucao", "injetora")
PORTA_MODELO = {"contexto": 8081, "solucao": 8082, "injetora": 8083}
CONTEXTO_TOKENS = 4096  # a entrada mais longa (contexto + código) cabe com folga
BINARIO_LOCAL = Path("ferramentas/llama.cpp")
NOMES_BINARIO = ("llama-server.exe", "llama-server")
ESPERA_MAXIMA = 180  # segundos para os 3 modelos carregarem
INTERVALO_ESPERA = 1
PASTA_LOGS = Path("saida/logs")


def achar_llama_server(indicado: str | None) -> Path:
    candidatos = [Path(indicado)] if indicado else [BINARIO_LOCAL / nome for nome in NOMES_BINARIO]
    candidatos += [Path(achado) for nome in NOMES_BINARIO if (achado := shutil.which(nome))]
    for candidato in candidatos:
        if candidato.is_file():
            return candidato
    raise SystemExit(
        "llama-server não encontrado: baixe o llama.cpp (README, 'Subir com os modelos reais') ou passe --llama-server"
    )


def comando_modelo(binario: Path, gguf: Path, porta: int, threads: int) -> list[str]:
    return [
        str(binario),
        "-m",
        str(gguf),
        "--host",
        "127.0.0.1",
        "--port",
        str(porta),
        "-c",
        str(CONTEXTO_TOKENS),
        "-t",
        str(threads),
    ]


def subir_modelos(binario: Path, pasta: Path, threads: int) -> list[subprocess.Popen]:
    faltando = [t for t in TAREFAS if not (pasta / f"{t}.gguf").is_file()]
    if faltando:
        raise SystemExit(f"faltam os modelos {faltando} em {pasta}/ (saem do Kaggle: modelos/<tarefa>.gguf)")
    PASTA_LOGS.mkdir(parents=True, exist_ok=True)
    processos = []
    for tarefa in TAREFAS:
        log = (PASTA_LOGS / f"llama_{tarefa}.log").open("w", encoding="utf-8")
        comando = comando_modelo(binario, pasta / f"{tarefa}.gguf", PORTA_MODELO[tarefa], threads)
        processos.append(subprocess.Popen(comando, stdout=log, stderr=subprocess.STDOUT))  # noqa: S603 (binário local)
        print(f"{tarefa}: porta {PORTA_MODELO[tarefa]} (log em {log.name})", flush=True)
    return processos


def urls_dos_modelos() -> dict[str, str]:
    return {t: f"http://127.0.0.1:{PORTA_MODELO[t]}" for t in TAREFAS}


def esperar_modelos(urls: dict[str, str], processos: list[subprocess.Popen]) -> None:
    limite = time.monotonic() + ESPERA_MAXIMA
    while time.monotonic() < limite:
        caidos = [t for t, p in zip(TAREFAS, processos, strict=True) if p.poll() is not None]
        if caidos:
            raise SystemExit(f"llama-server parou: {caidos} (veja {PASTA_LOGS}/llama_<tarefa>.log)")
        estados = {t: estado_modelo(u) for t, u in urls.items()}
        if all(e == MODELO_OK for e in estados.values()):
            return
        time.sleep(INTERVALO_ESPERA)
    raise SystemExit(f"os modelos não ficaram prontos em {ESPERA_MAXIMA} s: {estados}")


def argumentos_da_api(args, urls: dict[str, str]) -> Namespace:
    return Namespace(
        mock=False,
        host=args.host,
        porta=args.porta,
        pasta=args.pasta,
        fila=args.fila,
        dados_treino=args.dados_treino,
        formatos=args.formatos,
        max_tentativas=args.max_tentativas,
        token=args.token,
        cors=args.cors,
        seed=None,
        url_contexto=urls["contexto"],
        url_solucao=urls["solucao"],
        url_injetora=urls["injetora"],
    )


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--llama-server", help="caminho do llama-server (padrão: ferramentas/llama.cpp/ ou PATH)")
    ap.add_argument("--modelos", default="modelos", help="pasta com contexto.gguf, solucao.gguf e injetora.gguf")
    ap.add_argument(
        "--threads",
        type=int,
        default=max(1, (os.cpu_count() or len(TAREFAS)) // len(TAREFAS)),
        help="threads de CPU por modelo",
    )
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--porta", type=int, default=PORTA_PADRAO)
    ap.add_argument("--pasta", default=PASTA_DADOS)
    ap.add_argument("--fila", default=FILA_PADRAO)
    ap.add_argument("--dados-treino", default="saida/treino")
    ap.add_argument("--formatos", default="funcao")
    ap.add_argument("--max-tentativas", type=int, default=20)
    ap.add_argument("--token", default=os.environ.get("REVCODE_ADMIN_TOKEN"))
    ap.add_argument("--cors", default="*")
    args = ap.parse_args()

    binario = achar_llama_server(args.llama_server)
    processos = subir_modelos(binario, Path(args.modelos), args.threads)
    try:
        urls = urls_dos_modelos()
        print("carregando os modelos...", flush=True)
        esperar_modelos(urls, processos)
        servidor, _ = criar_servidor(argumentos_da_api(args, urls))
        aviso = "" if args.token else " (SEM token: admin aberto)"
        print(f"RevCode API {VERSAO} [real] em http://{args.host}:{args.porta}/v1{aviso}", flush=True)
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("encerrando...", flush=True)
    finally:
        for processo in processos:
            processo.terminate()
        for processo in processos:
            processo.wait()


if __name__ == "__main__":
    main()
