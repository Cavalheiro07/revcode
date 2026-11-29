"""API HTTP do RevCode: o serviço das IAs e o fluxo do desafio diário, só com a biblioteca padrão.

Fluxo (regras 6 e 7 do CLAUDE.md):
    geração (IA 1 -> IA 2 -> IA 3 -> auditor)  ->  fila  ->  revisão humana (aprovar/rejeitar)
    ->  calendário (1 desafio por dia)  ->  jogador responde  ->  pontuação + gabarito + versão limpa

Modos:
  - real: a geração fala com os 3 `llama-server` (gerar.py); precisa dos modelos GGUF;
  - mock (--mock): a "geração" monta desafios a partir do split de teste do dataset 3, com o
    mesmo formato. Serve para o front e o back desenvolverem antes de os modelos existirem.

Rotas públicas (jogador):
    GET  /v1/saude                       estado do serviço e do estoque
    GET  /v1/categorias                  as 9 caixas do jogo (chave, rótulo e descrição em inglês)
    GET  /v1/desafios/hoje[?data=AAAA-MM-DD]   desafio do dia, SEM gabarito
    GET  /v1/desafios/{id}               desafio agendado (sem gabarito)
    POST /v1/desafios/{id}/resposta      {"marcadas": [...]} -> pontos, gabarito, código limpo
Rotas de administração (cabeçalho X-Admin-Token quando --token/REVCODE_ADMIN_TOKEN existe):
    GET  /v1/admin/fila                  desafios gerados aguardando revisão (com gabarito)
    GET  /v1/admin/desafios/{id}         qualquer desafio, completo
    POST /v1/admin/desafios/{id}/aprovar {"revisor": "nome"}
    POST /v1/admin/desafios/{id}/rejeitar {"revisor": "nome", "motivo": "..."}
    GET  /v1/admin/calendario            agenda e estoque de segurança
    POST /v1/admin/calendario            {"id": "...", "data": "AAAA-MM-DD"}
    POST /v1/admin/gerar                 {"quantidade": 5} -> geração em segundo plano
    GET  /v1/admin/gerar                 andamento da geração
Ferramentas (administração):
    POST /v1/ferramentas/analisar        {"codigo", "contexto"?} -> achados do auditor
    POST /v1/ferramentas/auditar         {"contexto", "codigo_limpo", "saida_ia3"} -> veredito

Uso:
    python api.py --mock                         # http://127.0.0.1:8000, desafios do dataset
    python api.py --token segredo --porta 8000   # real: suba antes os llama-server (gerar.py)
Contrato completo: API.md e openapi.json.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import random
import re
import threading
import time
import urllib.error
import urllib.request
from collections import Counter
from dataclasses import asdict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from common import CATEGORIAS, EXPLICACOES, analisar, configurar_console, ler_jsonl, remover_marcacoes, separar_entrada

VERSAO = "1.0"
PORTA_PADRAO = 8000
PASTA_DADOS = "saida/api"
FILA_PADRAO = "saida/desafios/fila.jsonl"
MAX_CORPO_BYTES = 256 * 1024
ESTOQUE_MINIMO = 7  # dias de desafios aprovados e não agendados (regra 6: estoque de segurança)
# Pontuação (regra do jogo): marcar o que não existe custa mais do que deixar passar um erro real.
PONTOS_ACERTO = 10
PONTOS_FALSO_POSITIVO = -10
PONTOS_OMISSAO = -5
DATA_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SECAO_EXEMPLOS = "\n\nExamples:\n"
TIMEOUT_SAUDE_MODELO = 2  # segundos: o /health do llama-server responde na hora
MODELO_OK, MODELO_CARREGANDO, MODELO_FORA = "ok", "carregando", "fora"
# As caixas do jogo: multiplas_responsabilidades saiu (decisão do grupo, 18/10/2026): o auditor não a detecta,
# então ela nunca seria a resposta certa e o jogador aprenderia a ignorá-la.
CATEGORIAS_DO_JOGO = [c for c in CATEGORIAS if c != "multiplas_responsabilidades"]
PAGINA_DEMO = Path(__file__).parent / "web" / "demo.html"  # cliente de referência, servido em /

ROTULOS = {
    "nome_generico": ("Generic name", "Generic, abbreviated or misleading names (data, tmp, calc, single letters)."),
    "magic_values": ("Magic values", "Unexplained business numbers or strings in the middle of the code."),
    "erro_vago": ("Vague error handling", "Bare except, catching Exception, or silencing errors with pass."),
    "duplicacao": ("Duplication", "The same logic copied and pasted in more than one place."),
    "multiplas_responsabilidades": (
        "Multiple responsibilities",
        "The function does more than the problem asks (computes, saves, notifies...).",
    ),
    "efeito_colateral": ("Side effect", "Mutable default argument, changing a parameter, or global state."),
    "comentario_ruim": ("Bad comment", "A comment that contradicts the code, states the obvious, or is dead code."),
    "codigo_morto": ("Dead code", "Imports, variables or branches that are never used; unreachable code."),
    "condicional_confusa": ("Confusing conditional", "== True, == None, needless nested ifs or deep nesting."),
    "retorno_inconsistente": ("Inconsistent return", "The function sometimes returns a value and sometimes None."),
}


class ErroApi(Exception):
    def __init__(self, status: HTTPStatus, mensagem: str) -> None:
        super().__init__(mensagem)
        self.status, self.mensagem = status, mensagem


def hoje() -> str:
    return dt.date.today().isoformat()


def agora() -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S")


# --------------------------------------------------------------------------
# Desafios: visão pública e correção
# --------------------------------------------------------------------------


def categorias_do_jogo() -> list[dict]:
    return [{"chave": c, "rotulo": ROTULOS[c][0], "descricao": ROTULOS[c][1]} for c in CATEGORIAS_DO_JOGO]


def visao_publica(desafio: dict, data: str | None = None) -> dict:
    """O que o jogador vê ANTES de responder: nada do gabarito nem da versão limpa."""
    return {
        "id": desafio["id"],
        "data": data,
        "contexto": desafio["contexto"],
        "codigo": desafio["codigo_exibido"],
        "categorias": categorias_do_jogo(),
    }


def pontuar(presentes: set[str], marcadas: set[str]) -> dict:
    acertos, falsos, omissoes = presentes & marcadas, marcadas - presentes, presentes - marcadas
    pontos = PONTOS_ACERTO * len(acertos) + PONTOS_FALSO_POSITIVO * len(falsos) + PONTOS_OMISSAO * len(omissoes)
    return {
        "pontos": pontos,
        "maximo": PONTOS_ACERTO * len(presentes),
        "perfeito": not falsos and not omissoes,
        "acertos": sorted(acertos),
        "falsos_positivos": sorted(falsos),
        "omissoes": sorted(omissoes),
    }


def corrigir(desafio: dict, marcadas: list) -> dict:
    """Pontuação + o que o jogador vê DEPOIS de responder (regra 7)."""
    if not isinstance(marcadas, list) or not all(isinstance(m, str) for m in marcadas):
        raise ErroApi(HTTPStatus.BAD_REQUEST, "'marcadas' deve ser uma lista de chaves de categoria")
    desconhecidas = sorted(set(marcadas) - set(CATEGORIAS_DO_JOGO))
    if desconhecidas:
        raise ErroApi(HTTPStatus.BAD_REQUEST, f"categorias desconhecidas: {desconhecidas}")
    resultado = pontuar(set(desafio["categorias"]), set(marcadas))
    return {
        **resultado,
        "gabarito": desafio["gabarito"],
        "codigo_exibido": desafio["codigo_exibido"],
        "codigo_limpo": desafio["codigo_limpo"],
    }


# --------------------------------------------------------------------------
# Armazenamento: fila (jsonl do gerador) + estado da revisão e do calendário (json)
# --------------------------------------------------------------------------


class Armazem:
    """Arquivos simples, protegidos por um lock: o back pode trocar por um banco depois."""

    def __init__(self, pasta: str | Path, fila: str | Path) -> None:
        self.pasta, self.fila = Path(pasta), Path(fila)
        self.pasta.mkdir(parents=True, exist_ok=True)
        self.arquivo_estado = self.pasta / "estado.json"
        self.lock = threading.Lock()

    def _estado(self) -> dict:
        if not self.arquivo_estado.exists():
            return {"aprovados": {}, "rejeitados": {}, "calendario": {}}
        return json.loads(self.arquivo_estado.read_text(encoding="utf-8"))

    def _gravar(self, estado: dict) -> None:
        temporario = self.arquivo_estado.with_suffix(".tmp")
        temporario.write_text(json.dumps(estado, ensure_ascii=False, indent=1), encoding="utf-8")
        temporario.replace(self.arquivo_estado)

    def gerados(self) -> dict[str, dict]:
        return {d["id"]: d for d in ler_jsonl(self.fila)} if self.fila.exists() else {}

    def acrescentar(self, desafio: dict) -> None:
        with self.lock:
            self.fila.parent.mkdir(parents=True, exist_ok=True)
            with self.fila.open("a", encoding="utf-8") as arquivo:
                arquivo.write(json.dumps(desafio, ensure_ascii=False) + "\n")

    def pendentes(self) -> list[dict]:
        estado = self._estado()
        revisados = set(estado["aprovados"]) | set(estado["rejeitados"])
        return [d for i, d in self.gerados().items() if i not in revisados]

    def obter(self, id_: str) -> dict:
        estado = self._estado()
        desafio = estado["aprovados"].get(id_) or self.gerados().get(id_)
        if desafio is None:
            raise ErroApi(HTTPStatus.NOT_FOUND, f"desafio {id_} não existe")
        return desafio

    def revisar(self, id_: str, aprovado: bool, revisor: str, motivo: str = "") -> dict:
        with self.lock:
            estado = self._estado()
            desafio = self.gerados().get(id_)
            if desafio is None:
                raise ErroApi(HTTPStatus.NOT_FOUND, f"desafio {id_} não está na fila")
            if id_ in estado["aprovados"] or id_ in estado["rejeitados"]:
                raise ErroApi(HTTPStatus.CONFLICT, f"desafio {id_} já foi revisado")
            revisao = {"revisor": revisor, "em": agora(), "motivo": motivo}
            if aprovado:
                estado["aprovados"][id_] = {**desafio, "revisao": revisao}
            else:
                estado["rejeitados"][id_] = revisao
            self._gravar(estado)
            return {"id": id_, "aprovado": aprovado, **revisao}

    def agendar(self, id_: str, data: str) -> dict:
        if not DATA_RE.match(data or ""):
            raise ErroApi(HTTPStatus.BAD_REQUEST, "data deve ser AAAA-MM-DD")
        with self.lock:
            estado = self._estado()
            if id_ not in estado["aprovados"]:
                raise ErroApi(HTTPStatus.CONFLICT, "só desafio aprovado por um humano pode ir para o calendário")
            ocupado = estado["calendario"].get(data)
            if ocupado and ocupado != id_:
                raise ErroApi(HTTPStatus.CONFLICT, f"{data} já tem o desafio {ocupado}")
            if id_ in estado["calendario"].values():
                raise ErroApi(HTTPStatus.CONFLICT, f"desafio {id_} já está agendado")
            estado["calendario"][data] = id_
            self._gravar(estado)
            return {"data": data, "id": id_}

    def do_dia(self, data: str) -> dict:
        estado = self._estado()
        id_ = estado["calendario"].get(data)
        if id_ is None:
            raise ErroApi(HTTPStatus.NOT_FOUND, f"nenhum desafio agendado para {data}")
        return estado["aprovados"][id_]

    def agendado(self, id_: str) -> tuple[dict, str]:
        """(desafio, data) de um desafio agendado até hoje (não dá para ver o de amanhã)."""
        estado = self._estado()
        datas = [d for d, i in estado["calendario"].items() if i == id_ and d <= hoje()]
        if not datas:
            raise ErroApi(HTTPStatus.NOT_FOUND, f"desafio {id_} não está disponível")
        return estado["aprovados"][id_], datas[0]

    def calendario(self) -> dict:
        estado = self._estado()
        agendados = set(estado["calendario"].values())
        estoque = [i for i in estado["aprovados"] if i not in agendados]
        futuros = sorted(d for d in estado["calendario"] if d >= hoje())
        return {
            "calendario": dict(sorted(estado["calendario"].items())),
            "estoque": estoque,
            "dias_agendados_a_frente": len(futuros),
            "pendentes_de_revisao": len(self.pendentes()),
            "alerta_estoque": len(estoque) + len(futuros) < ESTOQUE_MINIMO,
        }


# --------------------------------------------------------------------------
# Geração em segundo plano (real com os llama-server, ou mock a partir do dataset)
# --------------------------------------------------------------------------


def contextos_por_problema(pasta: Path) -> dict[str, str]:
    """id do problema -> contexto (enunciado + exemplos) dos datasets 1 e 2."""
    contextos = {}
    for arquivo in sorted(pasta.glob("dataset_solucao.*.jsonl")):
        for r in ler_jsonl(arquivo):
            contextos.setdefault(r["meta"]["id"], r["input"])
    for arquivo in sorted(pasta.glob("dataset_contexto.*.jsonl")):
        for r in ler_jsonl(arquivo):
            contextos.setdefault(r["meta"]["id"], r["output"])
    return contextos


def desafio_de_registro(registro: dict, contextos: dict[str, str]) -> dict:
    """Um exemplo do dataset 3 no formato que o gerar.py produz."""
    _, limpo = separar_entrada(registro["input"])
    exibido, _ = remover_marcacoes(registro["output"])
    problema = registro["meta"].get("problema", "")
    contexto = contextos.get(problema, "Read the code below and mark every clean-code problem you find.")
    return {
        "id": hashlib.sha1((contexto + exibido).encode()).hexdigest()[:12],
        "status": "aprovado",
        "contexto": contexto.split(SECAO_EXEMPLOS)[0] + _exemplos(contexto),
        "codigo_limpo": limpo,
        "codigo_exibido": exibido,
        "categorias": registro["categorias"],
        "gabarito": registro["gabarito"],
        "sugestoes": [],
        "meta": {"mock": True, "problema": problema, "origem": registro["meta"].get("origem"), "criado_em": agora()},
    }


def _exemplos(contexto: str) -> str:
    return SECAO_EXEMPLOS + contexto.split(SECAO_EXEMPLOS, 1)[1] if SECAO_EXEMPLOS in contexto else ""


class GeradorMock:
    """Sorteia exemplos do split de teste do dataset 3 (nunca do treino) e os põe na fila."""

    def __init__(self, pasta_datasets: str | Path, seed: int | None = None) -> None:
        pasta = Path(pasta_datasets)
        teste = pasta / "dataset_injetora.test.jsonl"
        self.registros = ler_jsonl(teste) if teste.exists() else []
        self.contextos = contextos_por_problema(pasta)
        self.rng = random.Random(seed)

    def gerar(self, ja_existentes: set[str]) -> tuple[dict | None, str]:
        if not self.registros:
            return None, "sem_dataset"
        for _ in range(len(self.registros)):
            desafio = desafio_de_registro(self.rng.choice(self.registros), self.contextos)
            if desafio["id"] not in ja_existentes:
                return desafio, ""
        return None, "dataset_esgotado"


def estado_modelo(url: str) -> str:
    """ok, carregando (o llama-server responde 503 enquanto lê o GGUF) ou fora."""
    try:
        with urllib.request.urlopen(f"{url.rstrip('/')}/health", timeout=TIMEOUT_SAUDE_MODELO):  # noqa: S310 (URL local, da CLI)
            return MODELO_OK
    except urllib.error.HTTPError as erro:
        return MODELO_CARREGANDO if erro.code == HTTPStatus.SERVICE_UNAVAILABLE else MODELO_FORA
    except (urllib.error.URLError, OSError):
        return MODELO_FORA


class GeradorReal:
    """Uma tentativa do pipeline de produção por chamada (gerar.gerar_desafio)."""

    def __init__(
        self, urls: dict[str, str], dados_treino: str | Path, formatos: set[str], seed: int | None = None
    ) -> None:
        from avaliar import chave_de_copia, ler_chat
        from gerar import CATEGORIAS_ATIVAS, cliente_http

        treino = ler_chat(Path(dados_treino) / "contexto.train.jsonl", None)
        self.tags = [
            r["messages"][1]["content"]
            for r in treino
            if any(f"<formato>{f}" in r["messages"][1]["content"] for f in formatos)
        ]
        self.copias = {chave_de_copia(r["messages"][2]["content"]) for r in treino}
        self.urls, self.modelo, self.ativas = urls, cliente_http(urls), CATEGORIAS_ATIVAS
        self.rng = random.Random(seed)

    def modelos(self) -> dict[str, str]:
        return {tarefa: estado_modelo(url) for tarefa, url in self.urls.items()}

    def gerar(self, ja_existentes: set[str]) -> tuple[dict | None, str]:
        from gerar import gerar_desafio

        desafio, motivo = gerar_desafio(self.modelo, self.rng.choice(self.tags), self.rng, self.copias, self.ativas)
        if desafio and desafio["id"] in ja_existentes:
            return None, "repetido_na_fila"
        return desafio, motivo


class Tarefa:
    """Geração em segundo plano: uma de cada vez, com o andamento consultável."""

    def __init__(self, armazem: Armazem, gerador, max_tentativas_por_desafio: int) -> None:
        self.armazem, self.gerador, self.max_tentativas = armazem, gerador, max_tentativas_por_desafio
        self.lock = threading.Lock()
        self.estado = {"rodando": False, "pedidos": 0, "gerados": 0, "tentativas": 0, "descartes": {}}

    def iniciar(self, quantidade: int) -> dict:
        with self.lock:
            if self.estado["rodando"]:
                raise ErroApi(HTTPStatus.CONFLICT, "já existe uma geração em andamento")
            self.estado = {
                "rodando": True,
                "pedidos": quantidade,
                "gerados": 0,
                "tentativas": 0,
                "descartes": {},
                "iniciada_em": agora(),
            }
        threading.Thread(target=self._rodar, args=(quantidade,), daemon=True).start()
        return self.andamento()

    def andamento(self) -> dict:
        with self.lock:
            return json.loads(json.dumps(self.estado))

    def _rodar(self, quantidade: int) -> None:
        descartes: Counter = Counter()
        try:
            for _ in range(quantidade * self.max_tentativas):
                if self.estado["gerados"] >= quantidade:
                    break
                desafio, motivo = self.gerador.gerar(set(self.armazem.gerados()))
                with self.lock:
                    self.estado["tentativas"] += 1
                if desafio is None:
                    descartes[motivo] += 1
                    with self.lock:
                        self.estado["descartes"] = dict(descartes)
                    continue
                self.armazem.acrescentar(desafio)
                with self.lock:
                    self.estado["gerados"] += 1
        except Exception as erro:  # noqa: BLE001 (a thread não pode morrer calada: o erro vai para o andamento)
            with self.lock:
                self.estado["erro"] = repr(erro)
        finally:
            with self.lock:
                self.estado["rodando"] = False
                self.estado["terminada_em"] = agora()


# --------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------


def _corpo_de_achados(corpo: dict) -> dict:
    codigo = corpo.get("codigo")
    if not isinstance(codigo, str):
        raise ErroApi(HTTPStatus.BAD_REQUEST, "'codigo' é obrigatório")
    achados = analisar(codigo, corpo.get("contexto"))
    if achados is None:
        raise ErroApi(HTTPStatus.UNPROCESSABLE_ENTITY, "o código não é Python válido")
    return {"achados": [{**asdict(a), "explicacao": EXPLICACOES.get(a.origem, "")} for a in achados]}


def _corpo_de_auditoria(corpo: dict) -> dict:
    from validar import auditar_desafio

    faltando = [c for c in ("contexto", "codigo_limpo", "saida_ia3") if not isinstance(corpo.get(c), str)]
    if faltando:
        raise ErroApi(HTTPStatus.BAD_REQUEST, f"campos obrigatórios: {faltando}")
    return asdict(auditar_desafio(corpo["contexto"], corpo["codigo_limpo"], corpo["saida_ia3"]))


class Servico:
    """As regras de cada rota, sem nada de HTTP (fácil de testar e de portar para o back)."""

    def __init__(self, armazem: Armazem, tarefa: Tarefa, modo: str) -> None:
        self.armazem, self.tarefa, self.modo = armazem, tarefa, modo

    def modelos(self) -> dict[str, str] | None:
        """Estado de cada llama-server (só no modo real)."""
        return self.tarefa.gerador.modelos() if hasattr(self.tarefa.gerador, "modelos") else None

    def saude(self) -> dict:
        calendario = self.armazem.calendario()
        modelos = self.modelos()
        saude = {
            "ok": modelos is None or all(e == MODELO_OK for e in modelos.values()),
            "versao": VERSAO,
            "modo": self.modo,
            "hoje": hoje(),
            "estoque": len(calendario["estoque"]),
            "alerta_estoque": calendario["alerta_estoque"],
        }
        return saude if modelos is None else {**saude, "modelos": modelos}

    def _gerar(self, corpo: dict) -> dict:
        quantidade = _quantidade(corpo)
        fora = sorted(t for t, e in (self.modelos() or {}).items() if e != MODELO_OK)
        if fora:
            raise ErroApi(HTTPStatus.SERVICE_UNAVAILABLE, f"modelos fora do ar ou carregando: {fora}")
        return self.tarefa.iniciar(quantidade)

    def _do_dia(self, consulta: dict):
        data = consulta.get("data", [hoje()])[0]
        if data > hoje():
            raise ErroApi(HTTPStatus.FORBIDDEN, "o desafio de um dia futuro ainda não pode ser visto")
        return visao_publica(self.armazem.do_dia(data), data)

    def _agendado(self, id_: str):
        desafio, data = self.armazem.agendado(id_)
        return visao_publica(desafio, data)

    def _resposta(self, id_: str, corpo: dict):
        desafio, _ = self.armazem.agendado(id_)
        return corrigir(desafio, corpo.get("marcadas"))

    def publico(self, metodo: str, partes: list[str], consulta: dict, corpo: dict):
        rota, id_ = _rota(metodo, partes, posicao_id=1, fixos={"hoje"})
        acoes = {
            ("GET", ("saude",)): self.saude,
            ("GET", ("categorias",)): categorias_do_jogo,
            ("GET", ("desafios", "hoje")): lambda: self._do_dia(consulta),
            ("GET", ("desafios", "{id}")): lambda: self._agendado(id_),
            ("POST", ("desafios", "{id}", "resposta")): lambda: self._resposta(id_, corpo),
        }
        return _despachar(acoes, rota)

    def admin(self, metodo: str, partes: list[str], corpo: dict):
        rota, id_ = _rota(metodo, partes, posicao_id=1)
        acoes = {
            ("GET", ("fila",)): self.armazem.pendentes,
            ("GET", ("desafios", "{id}")): lambda: self.armazem.obter(id_),
            ("POST", ("desafios", "{id}", "aprovar")): lambda: self.armazem.revisar(
                id_, True, _texto(corpo, "revisor")
            ),
            ("POST", ("desafios", "{id}", "rejeitar")): lambda: self.armazem.revisar(
                id_, False, _texto(corpo, "revisor"), corpo.get("motivo", "")
            ),
            ("GET", ("calendario",)): self.armazem.calendario,
            ("POST", ("calendario",)): lambda: self.armazem.agendar(_texto(corpo, "id"), _texto(corpo, "data")),
            ("GET", ("gerar",)): self.tarefa.andamento,
            ("POST", ("gerar",)): lambda: self._gerar(corpo),
        }
        return _despachar(acoes, rota)

    def ferramentas(self, metodo: str, partes: list[str], corpo: dict):
        if metodo == "POST" and partes == ["analisar"]:
            return _corpo_de_achados(corpo)
        if metodo == "POST" and partes == ["auditar"]:
            return _corpo_de_auditoria(corpo)
        raise ErroApi(HTTPStatus.NOT_FOUND, "rota não encontrada")


MAX_QUANTIDADE = 50


def _rota(metodo: str, partes: list[str], posicao_id: int, fixos=frozenset()) -> tuple[tuple, str]:
    """("GET", ("desafios", "abc")) -> (("GET", ("desafios", "{id}")), "abc")."""
    if len(partes) <= posicao_id or partes[posicao_id] in fixos:
        return (metodo, tuple(partes)), ""
    modelo = (*partes[:posicao_id], "{id}", *partes[posicao_id + 1 :])
    return (metodo, modelo), partes[posicao_id]


def _despachar(acoes: dict, rota: tuple):
    if rota not in acoes:
        raise ErroApi(HTTPStatus.NOT_FOUND, "rota não encontrada")
    return acoes[rota]()


def _texto(corpo: dict, campo: str) -> str:
    valor = corpo.get(campo)
    if not isinstance(valor, str) or not valor.strip():
        raise ErroApi(HTTPStatus.BAD_REQUEST, f"'{campo}' é obrigatório")
    return valor.strip()


def _quantidade(corpo: dict) -> int:
    quantidade = corpo.get("quantidade", 1)
    if not isinstance(quantidade, int) or not 1 <= quantidade <= MAX_QUANTIDADE:
        raise ErroApi(HTTPStatus.BAD_REQUEST, f"'quantidade' deve ser um inteiro de 1 a {MAX_QUANTIDADE}")
    return quantidade


def _ler_chunked(arquivo) -> bytes:
    partes, total = [], 0
    while True:
        tamanho = int(arquivo.readline().split(b";")[0].strip() or b"0", 16)
        if tamanho == 0:
            arquivo.readline()  # linha vazia depois do último pedaço
            return b"".join(partes)
        total += tamanho
        if total > MAX_CORPO_BYTES:
            raise ErroApi(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "corpo grande demais")
        partes.append(arquivo.read(tamanho))
        arquivo.readline()  # o CRLF depois de cada pedaço


def criar_handler(servico: Servico, token: str | None, origem_cors: str):
    class Handler(BaseHTTPRequestHandler):
        server_version = f"RevCode/{VERSAO}"

        def log_message(self, _formato: str, *args) -> None:  # uma linha por pedido, sem o ruído padrão
            print(f"{agora()} {self.command} {self.path} -> {args[1] if len(args) > 1 else ''}", flush=True)

        def _responder(self, status: HTTPStatus, corpo) -> None:
            dados = json.dumps(corpo, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(dados)))
            self.send_header("Access-Control-Allow-Origin", origem_cors)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()
            self.wfile.write(dados)

        def _bruto(self) -> bytes:
            """O corpo com Content-Length ou em chunked (o RestClient do Spring manda assim sem buffering)."""
            if "chunked" in self.headers.get("Transfer-Encoding", "").lower():
                return _ler_chunked(self.rfile)
            tamanho = int(self.headers.get("Content-Length") or 0)
            if tamanho > MAX_CORPO_BYTES:
                raise ErroApi(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "corpo grande demais")
            return self.rfile.read(tamanho) if tamanho else b""

        def _corpo(self) -> dict:
            bruto = self._bruto()
            if not bruto:
                return {}
            try:
                corpo = json.loads(bruto)
            except json.JSONDecodeError as erro:
                raise ErroApi(HTTPStatus.BAD_REQUEST, "JSON inválido") from erro
            if not isinstance(corpo, dict):
                raise ErroApi(HTTPStatus.BAD_REQUEST, "o corpo deve ser um objeto JSON")
            return corpo

        def _exigir_admin(self) -> None:
            if token and self.headers.get("X-Admin-Token") != token:
                raise ErroApi(HTTPStatus.UNAUTHORIZED, "X-Admin-Token inválido")

        def _servir_demo(self) -> None:
            dados = PAGINA_DEMO.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)

        def _tratar(self, metodo: str) -> None:
            url = urlparse(self.path)
            partes = [p for p in url.path.split("/") if p]
            if metodo == "GET" and not partes and PAGINA_DEMO.exists():
                self._servir_demo()
                return
            try:
                if partes[:1] != ["v1"]:
                    raise ErroApi(HTTPStatus.NOT_FOUND, "use o prefixo /v1")
                corpo = self._corpo() if metodo == "POST" else {}
                if partes[1:2] == ["admin"]:
                    self._exigir_admin()
                    resposta = servico.admin(metodo, partes[2:], corpo)
                elif partes[1:2] == ["ferramentas"]:
                    self._exigir_admin()
                    resposta = servico.ferramentas(metodo, partes[2:], corpo)
                else:
                    resposta = servico.publico(metodo, partes[1:], parse_qs(url.query), corpo)
                self._responder(HTTPStatus.OK, resposta)
            except ErroApi as erro:
                self._responder(erro.status, {"erro": erro.mensagem})

        def do_GET(self) -> None:  # nome exigido pelo http.server
            self._tratar("GET")

        def do_POST(self) -> None:
            self._tratar("POST")

        def do_OPTIONS(self) -> None:  # pré-voo do CORS
            self._responder(HTTPStatus.NO_CONTENT, {})

    return Handler


def criar_servidor(args) -> tuple[ThreadingHTTPServer, Servico]:
    armazem = Armazem(args.pasta, args.fila)
    if args.mock:
        gerador, modo = GeradorMock(args.datasets, args.seed), "mock"
    else:
        urls = {"contexto": args.url_contexto, "solucao": args.url_solucao, "injetora": args.url_injetora}
        gerador, modo = GeradorReal(urls, args.dados_treino, set(args.formatos.split(",")), args.seed), "real"
    servico = Servico(armazem, Tarefa(armazem, gerador, args.max_tentativas), modo)
    token = args.token or os.environ.get("REVCODE_ADMIN_TOKEN")
    servidor = ThreadingHTTPServer((args.host, args.porta), criar_handler(servico, token, args.cors))
    return servidor, servico


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--porta", type=int, default=PORTA_PADRAO)
    ap.add_argument("--mock", action="store_true", help="desafios do split de teste do dataset 3, sem modelos")
    ap.add_argument("--datasets", default="saida", help="pasta dos dataset_*.jsonl (modo mock)")
    ap.add_argument("--dados-treino", default="saida/treino", help="pasta do exportar.py (modo real: tags)")
    ap.add_argument("--formatos", default="funcao", help="formatos pedidos à IA 1 no modo real")
    ap.add_argument("--pasta", default=PASTA_DADOS, help="estado da revisão e do calendário")
    ap.add_argument("--fila", default=FILA_PADRAO, help="fila de desafios gerados (jsonl)")
    ap.add_argument("--token", help="token de administração (ou REVCODE_ADMIN_TOKEN); sem ele, admin aberto")
    ap.add_argument("--cors", default="*", help="Access-Control-Allow-Origin (o endereço do front)")
    ap.add_argument("--max-tentativas", type=int, default=20, help="tentativas por desafio pedido")
    ap.add_argument("--url-contexto", default="http://127.0.0.1:8081")
    ap.add_argument("--url-solucao", default="http://127.0.0.1:8082")
    ap.add_argument("--url-injetora", default="http://127.0.0.1:8083")
    ap.add_argument("--seed", type=int, default=None)
    args = ap.parse_args()
    servidor, servico = criar_servidor(args)
    aviso = "" if (args.token or os.environ.get("REVCODE_ADMIN_TOKEN")) else " (SEM token: admin aberto)"
    print(f"RevCode API {VERSAO} [{servico.modo}] em http://{args.host}:{args.porta}/v1{aviso}", flush=True)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        servidor.shutdown()


if __name__ == "__main__":
    main()
