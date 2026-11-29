"""Utilidades compartilhadas pelos 3 scripts de dataset do RevCode.

- CATEGORIAS: os 10 checkboxes do jogo (chaves fixas, viram tokens especiais).
- analisar() / analisar_lote(): o auditor. Cada achado tem um nível:
    confirmado -> entra no gabarito;
    duvida     -> zona cinzenta: o exemplo é DESCARTADO (regras 1 e 3 do CLAUDE.md);
    sugestao   -> suspeita de categoria manual: o exemplo vai para revisão humana.
- gabarito(): achados confirmados -> dicts com explicação em inglês (exibida ao jogador).
- inserir_marcacoes() / remover_marcacoes(): formato ⟦categoria⟧ no fim da linha.
- executar(): roda código num diretório temporário com timeout e limites.
- formatar() / normalizar(): black; ast.unparse + black.
- impressao_digital() / similaridade(): deduplicação e pareamento por AST/tokens.
- split_de() / escrever_splits(): divisão train/val/test estável por problema.
- nao_ingles(): texto com letras fora do ASCII (o conteúdo exibido é em inglês).
"""

from __future__ import annotations

import ast
import builtins
import difflib
import hashlib
import io
import json
import keyword
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tokenize
import unicodedata
import warnings
from collections import Counter, defaultdict, deque
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

CATEGORIAS = [
    "nome_generico",
    "magic_values",
    "erro_vago",
    "duplicacao",
    "multiplas_responsabilidades",  # só sugestão automática; o gabarito é manual
    "efeito_colateral",
    "comentario_ruim",  # confirmado só para código comentado (ERA001)
    "codigo_morto",
    "condicional_confusa",
    "retorno_inconsistente",
]

# Níveis de achado
CONFIRMADO, DUVIDA, SUGESTAO = "confirmado", "duvida", "sugestao"

# Regras do ruff -> categoria
RUFF_MAP = {
    "E722": "erro_vago",
    "BLE001": "erro_vago",
    "S110": "erro_vago",
    "S112": "erro_vago",
    "B006": "efeito_colateral",
    "PLW0603": "efeito_colateral",
    "F841": "codigo_morto",
    "F401": "codigo_morto",
    "F811": "codigo_morto",
    "ERA001": "comentario_ruim",
    "E711": "condicional_confusa",
    "E712": "condicional_confusa",
    "SIM102": "condicional_confusa",
    "SIM103": "condicional_confusa",
    "SIM201": "condicional_confusa",
    "SIM202": "condicional_confusa",
    "SIM208": "condicional_confusa",
    "RET501": "retorno_inconsistente",
    "RET502": "retorno_inconsistente",
    "RET503": "retorno_inconsistente",
}

# Explicação exibida ao jogador (em inglês), por regra.
EXPLICACOES = {
    "ruff:E722": "Bare `except:` catches everything, even KeyboardInterrupt and SystemExit, and hides the real error.",
    "ruff:BLE001": "Catching the generic `Exception` hides which failure was expected; catch the specific exception.",
    "ruff:S110": "`except ...: pass` silently swallows the error, so failures go unnoticed.",
    "ruff:S112": "`except ...: continue` silently skips failures without handling them.",
    "ruff:B006": "Mutable default argument: the same list/dict is shared between calls and keeps state.",
    "ruff:PLW0603": "Modifying a global variable makes the function depend on and change hidden state.",
    "ruff:F841": "The variable is assigned but never used.",
    "ruff:F401": "The import is never used.",
    "ruff:F811": "This name is redefined before being used, so the first definition is dead code.",
    "ruff:ERA001": "Commented-out code is noise; delete it (version control keeps the history).",
    "ruff:E711": "Compare with None using `is` / `is not`, not `==` / `!=`.",
    "ruff:E712": "Comparing with True/False is redundant; use the value (or `not value`) directly.",
    "ruff:SIM102": "Nested `if` statements can be merged into a single condition with `and`.",
    "ruff:SIM103": "The `if` only returns True/False; return the condition directly.",
    "ruff:SIM201": "`not a == b` is harder to read than `a != b`.",
    "ruff:SIM202": "`not a != b` is harder to read than `a == b`.",
    "ruff:SIM208": "Double negation (`not not x`) is confusing; use the value directly.",
    "ruff:RET501": "`return None` is spelled out where no value is returned; a bare `return` is clearer.",
    "ruff:RET502": "Bare `return` in a function that returns values elsewhere; return an explicit value.",
    "ruff:RET503": "Some paths return a value and others fall off the end (implicit None).",
    "ast:nome_funcao": "The function name does not say what the function does.",
    "ast:nome_parametro": "The parameter name does not describe what it holds.",
    "ast:nome_variavel": "The variable name does not describe what it holds.",
    "ast:magic_num": "Unexplained number literal; give it a named constant.",
    "ast:magic_str": "The same string literal is repeated in comparisons; give it a named constant.",
    "ast:muta_parametro": "The function modifies an argument it received, a side effect the caller may not expect.",
    "ast:inalcancavel": "This code never runs: it comes after a return/raise/break/continue.",
    "ast:retorno_implicito": "Some paths return a value and others reach the end of the function (implicit None).",
    "ast:aninhamento": "Deeply nested conditionals are hard to follow; use early returns or extract functions.",
    "ast:duplicacao": "This block is duplicated elsewhere; extract it into a function or a loop.",
    "ast:io_e_calculo": "The function both computes a result and does I/O (print/input/open).",
    "ast:comentario_numeros": "The numbers in this comment do not match the code below it.",
    "ast:variavel_sem_uso": "This variable is assigned but never used.",
    "ast:comentario_template": "Leftover template comment: it says nothing about the code.",
    "ast:bloco_comentado": "Commented-out code is noise; delete it (version control keeps the history).",
}

NOMES_GENERICOS = {
    "data",
    "dados",
    "tmp",
    "temp",
    "aux",
    "obj",
    "var",
    "val",
    "valor",
    "res",
    "ret",
    "resp",
    "foo",
    "bar",
    "baz",
    "stuff",
    "thing",
    "coisa",
    "info",
    "lst",
    "lista",
    "arr",
    "dct",
    "dic",
    "my_list",
    "my_dict",
    "x1",
    "x2",
    "data1",
    "data2",
    "temp1",
    "temp2",
    "flag",
    "variavel",
    "teste",
}
FUNCOES_GENERICAS = {
    "calc",
    "func",
    "funcao",
    "process",
    "processar",
    "do",
    "doit",
    "do_it",
    "handle",
    "f",
    "fn",
    "helper",
    "aux",
    "do_stuff",
    "process_data",
    "run_it",
}
# Letra solta é nome_generico confirmado, exceto as idiomáticas.
LETRAS_PERMITIDAS = {"i", "j", "k", "_", "x", "y", "n", "e"}
NUMEROS_PERMITIDOS = {0, 1, 2, -1, 0.5, 10, 100}
NUMEROS_DUVIDOSOS = set(range(3, 10))  # o enunciado costuma defini-los (fizz 3, semana 7...)
METODOS_MUTAVEIS = {
    "append",
    "extend",
    "insert",
    "pop",
    "remove",
    "clear",
    "sort",
    "reverse",
    "update",
    "setdefault",
    "add",
    "discard",
    "popitem",
}
# Função que devolve um valor calculado e também faz I/O: suspeita de múltiplas responsabilidades.
CHAMADAS_IO = {"print", "input", "open"}
FUNCOES_DE_ENTRADA = {"main"}
PROFUNDIDADE_MAXIMA = 3
JANELA_DUPLICACAO = 3
MIN_OCORRENCIAS_DUPLICADAS = 2
MIN_REPETICOES_MAGIC_STR = 2
MIN_TAMANHO_LINHA_DUPLICADA = 5
LINHAS_TRIVIAIS = {"else:", "try:", "pass", "return", "break", "continue"}

TIMEOUT_RUFF = 120
TENTATIVAS_RUFF = 3
LINHA_SEM_LIMITE = 320  # máximo aceito pelo ruff
TAMANHO_ERRO_EXIBIDO = 500
LIMITE_MEMORIA_BYTES = 512 * 1024 * 1024  # juízes de competição costumam usar 256 MB
LIMITE_CPU_SEGUNDOS = 10
# Paralelismo com RAM contida: poucas tarefas em andamento (o Executor.map enfileiraria
# TODOS os problemas, com as 300 submissões de cada, antes de começar) e workers
# reciclados com frequência: o black (compilado com mypyc) vaza ~100 MB a cada 300
# formatações e limpar os caches não devolve a memória; só matar o processo devolve.
ULTIMO_ASCII = 0x7F
FRACAO_NUCLEOS = 3  # workers padrão = núcleos // 3 (o PC continua usável durante a geração)
TAREFAS_EM_ANDAMENTO_POR_WORKER = 2
TAREFAS_POR_WORKER = 3

# Windows: Job Object (limites do processo que executa código de terceiros)
_JOB_LIMITE_TEMPO_PROCESSO = 0x2
_JOB_LIMITE_PROCESSOS_ATIVOS = 0x8
_JOB_LIMITE_MEMORIA_PROCESSO = 0x100
_JOB_MATAR_AO_FECHAR = 0x2000
_JOB_INFO_LIMITES_ESTENDIDOS = 9
_CRIAR_SUSPENSO = 0x4
_UNIDADES_100NS_POR_SEGUNDO = 10_000_000

NUMERO_RE = re.compile(r"(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])")
MARCA_RE = re.compile(r"(?: ⟦[a-z_]+(?::\d+)?⟧)+[ \t]*$", re.MULTILINE)
MARCA_ITEM_RE = re.compile(r"⟦([a-z_]+)(?::(\d+))?⟧")
ALVO_RE = re.compile(r"\A<cats>([a-z_,]*)</cats>\n")
# Linha de comentário que, sem o `#`, é cabeçalho de bloco (`def f():`, `for x in y:`, `else:`) ou um
# comando de uma palavra: o ERA001 não a marca, mas ela é parte do código comentado em volta.
# Bloco de código comentado maior que isso entrega a solução ao jogador (a IA 3 costuma comentar a função
# limpa inteira) e ocupa sozinho as linhas do gabarito: o desafio é descartado (e não entra no treino).
MAX_LINHAS_CODIGO_COMENTADO = 3
REGRAS_CODIGO_COMENTADO = {"ruff:ERA001", "ast:bloco_comentado"}
COMANDOS_DE_UMA_PALAVRA = {"pass", "break", "continue"}
PREFIXO_DA_CLAUSULA = {
    "else": "if 1:\n    pass\n",
    "elif": "if 1:\n    pass\n",
    "except": "try:\n    pass\n",
    "finally": "try:\n    pass\n",
    "case": "match 1:\n ",
}
COMENTARIO_ESPECIAL_RE = re.compile(r"#!|#.*coding[:=]")
# Comentário deixado pelo template do exercício ("# Your code here", "# Good luck!").
COMENTARIO_TEMPLATE_RE = re.compile(
    r"#\s*(here( is)? your code|(write |put )?your code (goes )?here|code here|good luck|todo:? write)\b", re.I
)
# Comentário com acento/kanji que virou "????" ao mudar de encoding.
TEXTO_CORROMPIDO_RE = re.compile(r"\?{4,}")


def nao_ingles(texto: str) -> bool:
    """Tem letra fora do ASCII (japonês, chinês, acentos...) ou texto corrompido ("????", um comentário
    em outro idioma que perdeu o encoding): o conteúdo exibido ao jogador é em inglês.

    Estrito de propósito: descarta também o raro enunciado inglês com "é".
    """
    return any(ord(ch) > ULTIMO_ASCII and unicodedata.category(ch).startswith("L") for ch in texto) or bool(
        TEXTO_CORROMPIDO_RE.search(texto)
    )


@dataclass(frozen=True)
class Achado:
    categoria: str
    linha: int
    origem: str  # ex.: "ruff:E722" ou "ast:magic_num"
    grupo: int | None = None  # para erros de várias linhas (duplicação)
    nivel: str = CONFIRMADO


class ErroRuff(RuntimeError):
    """O ruff falhou: a geração para, em vez de tratar o código como limpo."""


# --------------------------------------------------------------------------
# Análise
# --------------------------------------------------------------------------


def analisar(codigo: str, contexto: str | None = None) -> list[Achado] | None:
    """Achados de um código, ou None se ele não parsear."""
    return analisar_lote([codigo], [contexto])[0]


def analisar_lote(codigos: list[str], contextos: list[str | None] | None = None) -> list[list[Achado] | None]:
    """Analisa vários códigos com UMA chamada ao ruff (muito mais rápido em escala).

    Levanta ErroRuff se o ruff falhar: falha nunca é tratada como "código limpo".
    """
    contextos = contextos or [None] * len(codigos)
    arvores = [parse_seguro(c) for c in codigos]
    validos = [i for i, a in enumerate(arvores) if a is not None]
    do_ruff = _rodar_ruff_lote([codigos[i] for i in validos])
    resultado: list[list[Achado] | None] = [None] * len(codigos)
    for i, achados_ruff in zip(validos, do_ruff, strict=True):
        achados = _sem_retorno_repetido(achados_ruff + _achados_ast(arvores[i], codigos[i], contextos[i]), arvores[i])
        achados += resto_do_bloco_comentado(achados, codigos[i])
        resultado[i] = sorted(set(achados), key=lambda a: (a.linha, a.categoria, a.origem))
    return resultado


def parse_seguro(codigo: str, modo: str = "exec") -> ast.AST | None:
    """ast.parse sem SyntaxWarning de código de terceiros; None se não parsear."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", SyntaxWarning)
        try:
            return ast.parse(codigo, mode=modo)
        except (SyntaxError, ValueError):
            return None


def _achados_ast(arvore: ast.Module, codigo: str, contexto: str | None) -> list[Achado]:
    return [
        *_nomes_genericos(arvore),
        *_magic_values(arvore, _numeros_do_texto(contexto or "")),
        *_mutacao_de_parametro(arvore),
        *_codigo_inalcancavel(arvore),
        *_retorno_implicito(arvore),
        *_aninhamento(arvore),
        *_duplicacao(codigo),
        *_io_e_calculo(arvore),
        *_comentario_numeros(codigo),
        *_variaveis_de_modulo_sem_uso(arvore),
        *_comentarios_de_template(codigo),
    ]


def confirmados(achados: list[Achado]) -> list[Achado]:
    return [a for a in achados if a.nivel == CONFIRMADO]


def duvidas(achados: list[Achado]) -> list[Achado]:
    return [a for a in achados if a.nivel == DUVIDA]


def sugestoes(achados: list[Achado]) -> list[Achado]:
    return [a for a in achados if a.nivel == SUGESTAO]


def categorias_de(achados: list[Achado]) -> set[str]:
    """Categorias do gabarito: só achados confirmados."""
    return {a.categoria for a in confirmados(achados)}


def _comando_ruff() -> list[str]:
    pasta_python = Path(sys.executable).parent  # ruff do mesmo venv, mesmo fora do PATH
    for candidato in (pasta_python / "ruff", pasta_python / "ruff.exe"):
        if candidato.exists():
            return [str(candidato)]
    exe = shutil.which("ruff")
    if exe:
        return [exe]
    try:
        import ruff  # noqa: F401
    except ImportError:
        raise SystemExit("ruff não encontrado: rode `pip install -r requirements.txt`") from None
    return [sys.executable, "-m", "ruff"]


def _rodar_ruff_lote(codigos: list[str]) -> list[list[Achado]]:
    if not codigos:
        return []
    with tempfile.TemporaryDirectory() as tmp:
        for i, codigo in enumerate(codigos):
            Path(tmp, f"c{i}.py").write_text(codigo, encoding="utf-8")
        itens = _executar_ruff(tmp)
    resultado: list[list[Achado]] = [[] for _ in codigos]
    for item in itens:
        if item.get("code") not in RUFF_MAP:
            continue
        indice = int(Path(item["filename"]).stem[1:])
        resultado[indice].append(Achado(RUFF_MAP[item["code"]], item["location"]["row"], f"ruff:{item['code']}"))
    return resultado


def _rodar_comando_ruff(argumentos: list[str], entrada: str | None = None) -> subprocess.CompletedProcess:
    """Roda o ruff. Um estouro de tempo isolado (PC carregado, antivírus) é tentado de novo;
    se todas as tentativas estouram, levanta ErroRuff (falha nunca vira "código limpo")."""
    for tentativa in range(1, TENTATIVAS_RUFF + 1):
        try:
            proc = subprocess.run(
                [*_comando_ruff(), *argumentos],
                input=entrada,
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=TIMEOUT_RUFF,
                check=False,
            )
            break
        except subprocess.TimeoutExpired as exc:
            if tentativa == TENTATIVAS_RUFF:
                raise ErroRuff(f"ruff demorou mais de {TIMEOUT_RUFF} s em {TENTATIVAS_RUFF} tentativas") from exc
    # 0 = sem alertas, 1 = com alertas; qualquer outro código é falha do ruff
    if proc.returncode not in (0, 1):
        raise ErroRuff(f"ruff falhou (código {proc.returncode}): {proc.stderr.strip()[:TAMANHO_ERRO_EXIBIDO]}")
    return proc


def corrigir_com_ruff(codigo: str, regras) -> str:
    """Aplica as correções do ruff (inclusive as "unsafe") só das regras pedidas.

    As unsafe podem mudar o comportamento (ex.: `== True` -> truthiness): quem usa
    tem que rodar os testes depois.
    """
    # sem limite de linha: o ruff não junta `if`s cuja condição passaria de 88 colunas; o black quebra depois
    proc = _rodar_comando_ruff(
        [
            "check",
            "--isolated",
            "--no-cache",
            "--line-length",
            str(LINHA_SEM_LIMITE),
            "--select",
            ",".join(regras),
            "--fix",
            "--unsafe-fixes",
            "--quiet",
            "--stdin-filename",
            "codigo.py",
            "-",
        ],
        codigo,
    )
    return proc.stdout


def _executar_ruff(pasta: str) -> list[dict]:
    proc = _rodar_comando_ruff(
        [
            "check",
            "--isolated",
            "--no-cache",
            "--no-respect-gitignore",
            "--select",
            ",".join(RUFF_MAP),
            "--output-format",
            "json",
            pasta,
        ]
    )
    try:
        return json.loads(proc.stdout or "[]")
    except json.JSONDecodeError as exc:
        raise ErroRuff(f"saída inválida do ruff: {proc.stdout[:TAMANHO_ERRO_EXIBIDO]!r}") from exc


def _alvos_de_loop(arvore: ast.AST) -> set[int]:
    """ids dos nós Name que são alvo de for/comprehension (uso idiomático)."""
    ids = set()
    for no in ast.walk(arvore):
        if isinstance(no, (ast.For, ast.comprehension)):
            ids.update(id(n) for n in ast.walk(no.target))
    return ids


def _nomes_genericos(arvore: ast.Module) -> list[Achado]:
    achados = []
    em_loop = _alvos_de_loop(arvore)
    for no in ast.walk(arvore):
        if isinstance(no, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if no.name.lower() in FUNCOES_GENERICAS:
                achados.append(Achado("nome_generico", no.lineno, "ast:nome_funcao"))
            achados += [
                Achado("nome_generico", arg.lineno, "ast:nome_parametro")
                for arg in no.args.args + no.args.kwonlyargs
                if nome_ruim(arg.arg)
            ]
        elif isinstance(no, ast.Name) and isinstance(no.ctx, ast.Store) and id(no) not in em_loop and nome_ruim(no.id):
            achados.append(Achado("nome_generico", no.lineno, "ast:nome_variavel"))
    return achados


def nome_ruim(nome: str) -> bool:
    """Nome genérico da lista ou letra solta fora do uso idiomático."""
    minusculo = nome.lower()
    return minusculo in NOMES_GENERICOS or (len(minusculo) == 1 and minusculo not in LETRAS_PERMITIDAS)


def _numeros_do_texto(texto: str) -> set[float]:
    return {float(n) for n in NUMERO_RE.findall(texto)}


def _valor_numerico(no: ast.AST) -> float | None:
    sinal = 1
    if isinstance(no, ast.UnaryOp) and isinstance(no.op, ast.USub):
        sinal, no = -1, no.operand
    if isinstance(no, ast.Constant) and isinstance(no.value, (int, float)) and not isinstance(no.value, bool):
        return sinal * no.value
    return None


def _nivel_do_numero(valor: float, numeros_do_contexto: set[float]) -> str | None:
    if valor in NUMEROS_PERMITIDOS:
        return None
    if valor in NUMEROS_DUVIDOSOS or valor in numeros_do_contexto:
        return DUVIDA
    return CONFIRMADO


def _operandos(no: ast.AST) -> list[ast.AST]:
    if isinstance(no, ast.BinOp) and not isinstance(no.op, ast.Pow):  # 10 ** 9 + 7, x ** 2...
        return [no.left, no.right]
    if isinstance(no, ast.AugAssign):
        return [no.value]
    if isinstance(no, ast.Compare):
        return [no.left, *no.comparators]
    return []


def _eh_string_de_regra(no: ast.AST) -> bool:
    return (
        isinstance(no, ast.Constant)
        and isinstance(no.value, str)
        and len(no.value) > 1
        and not no.value.startswith("__")
    )


def _magic_values(arvore: ast.AST, numeros_do_contexto: set[float]) -> list[Achado]:
    achados = []
    strings_comparadas = defaultdict(list)
    for no in ast.walk(arvore):
        for operando in _operandos(no):
            valor = _valor_numerico(operando)
            nivel = None if valor is None else _nivel_do_numero(valor, numeros_do_contexto)
            if nivel:
                achados.append(Achado("magic_values", no.lineno, "ast:magic_num", nivel=nivel))
            if isinstance(no, ast.Compare) and _eh_string_de_regra(operando):
                strings_comparadas[operando.value].append(no.lineno)
    for linhas in strings_comparadas.values():
        # string comparada uma vez só ('Yes', 'open') é zona cinzenta; repetida é regra de negócio
        nivel = CONFIRMADO if len(linhas) >= MIN_REPETICOES_MAGIC_STR else DUVIDA
        achados += [Achado("magic_values", n, "ast:magic_str", nivel=nivel) for n in linhas]
    return achados


def _funcoes(arvore: ast.AST):
    return (n for n in ast.walk(arvore) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)))


def _muta_parametro(no: ast.AST, params: set[str]) -> bool:
    # param.append(...), param.sort() ...
    chamada_mutavel = (
        isinstance(no, ast.Call)
        and isinstance(no.func, ast.Attribute)
        and isinstance(no.func.value, ast.Name)
        and no.func.value.id in params
        and no.func.attr in METODOS_MUTAVEIS
    )
    # atribuição indexada: param[chave] = valor
    atribuicao_indexada = (
        isinstance(no, ast.Subscript)
        and isinstance(no.ctx, ast.Store)
        and isinstance(no.value, ast.Name)
        and no.value.id in params
    )
    return chamada_mutavel or atribuicao_indexada


def _mutacao_de_parametro(arvore: ast.AST) -> list[Achado]:
    achados = []
    for func in _funcoes(arvore):
        params = {a.arg for a in func.args.args + func.args.kwonlyargs} - {"self", "cls"}
        achados += [
            Achado("efeito_colateral", no.lineno, "ast:muta_parametro")
            for no in ast.walk(func)
            if _muta_parametro(no, params)
        ]
    return achados


def _codigo_inalcancavel(arvore: ast.AST) -> list[Achado]:
    achados = []
    terminais = (ast.Return, ast.Raise, ast.Continue, ast.Break)
    for no in ast.walk(arvore):
        for campo in ("body", "orelse", "finalbody"):
            corpo = getattr(no, campo, None)
            if not isinstance(corpo, list):
                continue
            for i, stmt in enumerate(corpo[:-1]):
                if isinstance(stmt, terminais):
                    achados.append(Achado("codigo_morto", corpo[i + 1].lineno, "ast:inalcancavel"))
                    break
    return achados


def _proprios(func: ast.AST, tipo: type) -> list[ast.AST]:
    """Nós `tipo` da própria função (ou do próprio laço), sem entrar em funções, classes ou lambdas aninhadas."""
    escopos = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)
    pilha, achados = list(ast.iter_child_nodes(func)), []
    while pilha:
        no = pilha.pop()
        if isinstance(no, escopos):
            continue
        if isinstance(no, tipo):
            achados.append(no)
        pilha.extend(ast.iter_child_nodes(no))
    return achados


def _laco_sem_break(laco: ast.For | ast.AsyncFor | ast.While) -> bool:
    pilha = list(laco.body)
    while pilha:
        no = pilha.pop()
        if isinstance(no, ast.Break):
            return False
        if not isinstance(
            no, (ast.For, ast.AsyncFor, ast.While, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)
        ):
            pilha.extend(ast.iter_child_nodes(no))
    return True


def _pode_chegar_ao_fim(corpo: list[ast.stmt]) -> bool:
    """True se a execução pode sair do bloco sem return/raise (no fim da função, devolve None)."""
    if not corpo:
        return True
    ultimo = corpo[-1]
    if isinstance(ultimo, (ast.Return, ast.Raise)):
        return False
    if isinstance(ultimo, ast.If):
        return _pode_chegar_ao_fim(ultimo.body) or _pode_chegar_ao_fim(ultimo.orelse)
    if isinstance(ultimo, (ast.With, ast.AsyncWith)):
        return _pode_chegar_ao_fim(ultimo.body)
    if isinstance(ultimo, ast.Try):
        if ultimo.finalbody and not _pode_chegar_ao_fim(ultimo.finalbody):
            return False
        corpo_cai = _pode_chegar_ao_fim(ultimo.body) and (not ultimo.orelse or _pode_chegar_ao_fim(ultimo.orelse))
        return corpo_cai or any(_pode_chegar_ao_fim(h.body) for h in ultimo.handlers)
    if isinstance(ultimo, (ast.For, ast.AsyncFor, ast.While)):
        sem_break = _laco_sem_break(ultimo)
        infinito = isinstance(ultimo, ast.While) and isinstance(ultimo.test, ast.Constant) and bool(ultimo.test.value)
        if infinito and sem_break:
            return False
        return not (ultimo.orelse and sem_break and not _pode_chegar_ao_fim(ultimo.orelse))
    if isinstance(ultimo, ast.Match):
        coringa = isinstance(ultimo.cases[-1].pattern, ast.MatchAs) and ultimo.cases[-1].pattern.pattern is None
        return not coringa or any(_pode_chegar_ao_fim(caso.body) for caso in ultimo.cases)
    return True


def _retorno_implicito(arvore: ast.AST) -> list[Achado]:
    """Função que devolve valor em algum caminho e pode chegar ao fim sem return.

    O RET503 do ruff não enxerga o caminho que sai por um `except: pass` depois de um return dentro do try
    (achado na geração real de 18/10/2026; a mutação de erro_vago também cria esse caso).
    """
    achados = []
    for func in _funcoes(arvore):
        retornos = _proprios(func, ast.Return)
        com_valor = any(
            r.value is not None and not (isinstance(r.value, ast.Constant) and r.value.value is None) for r in retornos
        )
        if com_valor and _pode_chegar_ao_fim(func.body):
            achados.append(Achado("retorno_inconsistente", func.body[-1].end_lineno, "ast:retorno_implicito"))
    return achados


def _sem_retorno_repetido(achados: list[Achado], arvore: ast.AST) -> list[Achado]:
    """Se o ruff já marcou RET503 na função, o ast:retorno_implicito dela seria o mesmo problema duas vezes."""
    faixas = [(f.lineno, f.end_lineno) for f in _funcoes(arvore)]
    com_ruff = {
        faixa for faixa in faixas for a in achados if a.origem == "ruff:RET503" and faixa[0] <= a.linha <= faixa[1]
    }

    def repetido(achado: Achado) -> bool:
        return achado.origem == "ast:retorno_implicito" and any(
            inicio <= achado.linha <= fim for inicio, fim in com_ruff
        )

    return [a for a in achados if not repetido(a)]


def _aninhamento(arvore: ast.AST) -> list[Achado]:
    achados = []
    blocos = (ast.If, ast.For, ast.While, ast.Try, ast.With)

    def visitar(no: ast.AST, profundidade: int) -> None:
        for filho in ast.iter_child_nodes(no):
            if isinstance(filho, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                visitar(filho, 0)
            elif isinstance(filho, blocos):
                if profundidade + 1 > PROFUNDIDADE_MAXIMA and isinstance(filho, ast.If):
                    achados.append(Achado("condicional_confusa", filho.lineno, "ast:aninhamento"))
                visitar(filho, profundidade + 1)
            else:
                visitar(filho, profundidade)

    visitar(arvore, 0)
    return achados


def _linhas_para_duplicacao(codigo: str) -> list[tuple[int, str]]:
    uteis = []
    for numero, linha in enumerate(codigo.splitlines(), 1):
        texto = linha.strip()
        if len(texto) >= MIN_TAMANHO_LINHA_DUPLICADA and not texto.startswith("#") and texto not in LINHAS_TRIVIAIS:
            uteis.append((numero, re.sub(r"\s+", " ", texto)))
    return uteis


def _duplicacao(codigo: str) -> list[Achado]:
    """Janelas de N linhas não triviais idênticas (após normalizar espaços)."""
    uteis = _linhas_para_duplicacao(codigo)
    vistos: dict[tuple, list[list[int]]] = defaultdict(list)
    for i in range(len(uteis) - JANELA_DUPLICACAO + 1):
        janela = uteis[i : i + JANELA_DUPLICACAO]
        vistos[tuple(t for _, t in janela)].append([n for n, _ in janela])

    achados, grupo, usadas = [], 0, set()
    for ocorrencias in vistos.values():
        disjuntas = []
        for ocorr in ocorrencias:
            if not usadas.intersection(ocorr) and all(not set(ocorr) & set(d) for d in disjuntas):
                disjuntas.append(ocorr)
        if len(disjuntas) < MIN_OCORRENCIAS_DUPLICADAS:
            continue
        grupo += 1
        for ocorr in disjuntas:
            usadas.update(ocorr)
            achados += [Achado("duplicacao", n, "ast:duplicacao", grupo) for n in ocorr]
    return achados


# --------------------------------------------------------------------------
# Sugestões para as categorias manuais (vão para a fila de revisão humana)
# --------------------------------------------------------------------------


def _nos_do_escopo(func: ast.AST):
    """Nós da função sem descer em funções/classes/lambdas aninhadas."""
    pendentes = list(ast.iter_child_nodes(func))
    while pendentes:
        no = pendentes.pop()
        yield no
        if isinstance(no, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            continue
        pendentes.extend(ast.iter_child_nodes(no))


def _io_e_calculo(arvore: ast.AST) -> list[Achado]:
    """Função que devolve um valor calculado E faz print/input/open (sugestão)."""
    achados = []
    for func in _funcoes(arvore):
        if func.name in FUNCOES_DE_ENTRADA:
            continue
        proprios = list(_nos_do_escopo(func))
        faz_io = any(
            isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in CHAMADAS_IO for n in proprios
        )
        devolve = any(isinstance(n, ast.Return) and n.value is not None for n in proprios)
        if faz_io and devolve:
            achados.append(Achado("multiplas_responsabilidades", func.lineno, "ast:io_e_calculo", nivel=SUGESTAO))
    return achados


def comentarios(codigo: str) -> list[tuple[int, int, str]]:
    """(linha, coluna, texto) de cada comentário."""
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(codigo).readline))
    except (tokenize.TokenError, SyntaxError):
        return []
    return [(*t.start, t.string) for t in tokens if t.type == tokenize.COMMENT]


def _codigo_comentado_por(linhas: list[str], numero: int, coluna: int) -> str:
    """Comentário no fim da linha fala da própria linha; sozinho, da próxima com código."""
    antes = linhas[numero - 1][:coluna]
    if antes.strip():
        return antes
    return next((linha for linha in linhas[numero:] if linha.strip() and not linha.strip().startswith("#")), "")


def _variaveis_de_modulo_sem_uso(arvore: ast.Module) -> list[Achado]:
    """Variável atribuída no módulo e nunca lida (o F841 do ruff só olha dentro de funções).

    Como o ruff, ignora desempacotamento em tupla, `_` e nomes `__dunder__` (`__author__`).
    """
    lidos = {n.id for n in ast.walk(arvore) if isinstance(n, ast.Name) and not isinstance(n.ctx, ast.Store)}
    lidos |= {nome for n in ast.walk(arvore) if isinstance(n, (ast.Global, ast.Nonlocal)) for nome in n.names}
    achados = []
    for stmt in arvore.body:
        alvos = (
            stmt.targets
            if isinstance(stmt, ast.Assign)
            else [stmt.target]
            if isinstance(stmt, (ast.AnnAssign, ast.AugAssign))
            else []
        )
        for alvo in alvos:
            nome = alvo.id if isinstance(alvo, ast.Name) else None
            if nome and nome != "_" and not (nome.startswith("__") and nome.endswith("__")) and nome not in lidos:
                achados.append(Achado("codigo_morto", stmt.lineno, "ast:variavel_sem_uso"))
    return achados


def resto_do_bloco_comentado(achados: list[Achado], codigo: str) -> list[Achado]:
    """Linhas de um bloco de código comentado que o ERA001 deixa passar (`# def f():`, `# else:`).

    Sem isto, o gabarito marca só parte do bloco e quem aponta a linha `# for ...:` perde pontos.
    Só olha blocos (comentários em linhas seguidas, sozinhos na linha) com alguma linha do ERA001.
    """
    marcadas = {a.linha for a in achados if a.origem == "ruff:ERA001"}
    if not marcadas:
        return []
    sozinhos = {
        numero: texto
        for numero, coluna, texto in comentarios(codigo)
        if not codigo.splitlines()[numero - 1][:coluna].strip()
    }
    achados_novos, bloco = [], []
    for numero in [*sorted(sozinhos), None]:
        if bloco and (numero is None or numero != bloco[-1] + 1):
            if marcadas.intersection(bloco):
                achados_novos += [
                    Achado("comentario_ruim", n, "ast:bloco_comentado")
                    for n in bloco
                    if n not in marcadas and _parte_de_codigo(sozinhos[n])
                ]
            bloco = []
        if numero is not None:
            bloco.append(numero)
    return achados_novos


def codigo_comentado_longo(achados: list[Achado]) -> bool:
    """Algum bloco de código comentado passa de MAX_LINHAS_CODIGO_COMENTADO linhas seguidas."""
    linhas = sorted({a.linha for a in confirmados(achados) if a.origem in REGRAS_CODIGO_COMENTADO})
    seguidas = 0
    for anterior, atual in zip([None, *linhas], linhas, strict=False):
        seguidas = seguidas + 1 if anterior == atual - 1 else 1
        if seguidas > MAX_LINHAS_CODIGO_COMENTADO:
            return True
    return False


def _parte_de_codigo(comentario: str) -> bool:
    texto = comentario.lstrip("#").strip()
    if texto in COMANDOS_DE_UMA_PALAVRA:
        return True
    if not texto.endswith(":"):
        return False
    prefixo = PREFIXO_DA_CLAUSULA.get(re.match(r"\w*", texto).group(), "")
    return parse_seguro(f"{prefixo}{texto}\n    pass") is not None


def _comentarios_de_template(codigo: str) -> list[Achado]:
    return [
        Achado("comentario_ruim", numero, "ast:comentario_template")
        for numero, _, texto in comentarios(codigo)
        if COMENTARIO_TEMPLATE_RE.match(texto)
    ]


def _comentario_numeros(codigo: str) -> list[Achado]:
    """Comentário com números que não aparecem no código comentado (sugestão)."""
    linhas = codigo.splitlines()
    achados = []
    for numero, coluna, texto in comentarios(codigo):
        if COMENTARIO_ESPECIAL_RE.match(texto):  # `# coding: utf-8`, `#!/usr/bin/python3`: não falam do código
            continue
        do_comentario = _numeros_do_texto(texto)
        do_codigo = _numeros_do_texto(_codigo_comentado_por(linhas, numero, coluna))
        if do_comentario and do_codigo and not do_comentario & do_codigo:
            achados.append(Achado("comentario_ruim", numero, "ast:comentario_numeros", nivel=SUGESTAO))
    return achados


# --------------------------------------------------------------------------
# Gabarito e marcações ⟦categoria⟧
# --------------------------------------------------------------------------


def gabarito(achados: list[Achado]) -> list[dict]:
    """Gabarito exibível: achados confirmados com linha, regra e explicação."""
    return [
        {
            "linha": a.linha,
            "categoria": a.categoria,
            "grupo": a.grupo,
            "regra": a.origem,
            "explicacao": EXPLICACOES.get(a.origem, ""),
        }
        for a in confirmados(achados)
    ]


def resumo_achados(achados: list[Achado]) -> list[dict]:
    """Dúvidas/sugestões para o revisor humano."""
    return [
        {
            "linha": a.linha,
            "categoria": a.categoria,
            "regra": a.origem,
            "nivel": a.nivel,
            "explicacao": EXPLICACOES.get(a.origem, ""),
        }
        for a in achados
        if a.nivel != CONFIRMADO
    ]


def inserir_marcacoes(codigo: str, achados: list[Achado]) -> str:
    """Marca só os achados confirmados (dúvidas e sugestões não viram gabarito)."""
    por_linha: dict[int, list[str]] = defaultdict(list)
    for a in confirmados(achados):
        marca = f"⟦{a.categoria}:{a.grupo}⟧" if a.grupo else f"⟦{a.categoria}⟧"
        if marca not in por_linha[a.linha]:
            por_linha[a.linha].append(marca)
    saida = []
    for numero, linha in enumerate(codigo.splitlines(), 1):
        marcas = por_linha.get(numero)
        saida.append(f"{linha.rstrip()} {' '.join(marcas)}" if marcas else linha)
    return "\n".join(saida) + "\n"


def remover_marcacoes(codigo_marcado: str) -> tuple[str, list[dict]]:
    """Separa o código exibido das marcações [{categoria, linha, grupo}]."""
    marcas = []
    for numero, linha in enumerate(codigo_marcado.splitlines(), 1):
        for categoria, grupo in MARCA_ITEM_RE.findall(linha):
            marcas.append({"categoria": categoria, "linha": numero, "grupo": int(grupo) if grupo else None})
    return MARCA_RE.sub("", codigo_marcado), marcas


def entrada_injetora(codigo: str, categorias) -> str:
    """Entrada da IA 3: categorias pedidas + código limpo.

    O modelo aprende a injetar SÓ as categorias pedidas; em produção, pedir
    as categorias raras é o que equilibra a distribuição dos desafios.
    """
    return f"<cats>{','.join(sorted(categorias))}</cats>\n{codigo}"


def separar_entrada(entrada: str) -> tuple[list[str], str]:
    """Inverso de entrada_injetora(): (categorias pedidas, código limpo)."""
    alvo = ALVO_RE.match(entrada)
    if not alvo:
        return [], entrada
    return [c for c in alvo.group(1).split(",") if c], entrada[alvo.end() :]


# --------------------------------------------------------------------------
# Execução e formatação
# --------------------------------------------------------------------------


def _limites() -> None:  # executado no processo filho (Linux)
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (LIMITE_MEMORIA_BYTES, LIMITE_MEMORIA_BYTES))
        resource.setrlimit(resource.RLIMIT_CPU, (LIMITE_CPU_SEGUNDOS, LIMITE_CPU_SEGUNDOS))
    except (ImportError, ValueError, OSError):
        return


def _ambiente_minimo() -> dict[str, str]:
    env = {"PATH": os.environ.get("PATH", ""), "PYTHONHASHSEED": "0", "PYTHONIOENCODING": "utf-8"}
    if os.name == "nt":  # sem estas variáveis o Python do Windows falha ao iniciar
        for chave in ("SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP", "WINDIR"):
            if chave in os.environ:
                env[chave] = os.environ[chave]
    return env


def _interpretador() -> str:
    """Python base, e não o launcher do venv (que abriria um 2º processo e esbarraria
    no limite de 1 processo do Job Object). -E -s: o código executado não usa o venv."""
    return getattr(sys, "_base_executable", None) or sys.executable


def _job_do_windows():
    """Job Object com limite de memória, CPU e 1 processo; mata tudo ao ser fechado."""
    import ctypes
    from ctypes import wintypes

    class ContadoresIO(ctypes.Structure):
        _fields_ = [
            (nome, ctypes.c_ulonglong)
            for nome in (
                "ReadOperationCount",
                "WriteOperationCount",
                "OtherOperationCount",
                "ReadTransferCount",
                "WriteTransferCount",
                "OtherTransferCount",
            )
        ]

    class LimitesBasicos(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", wintypes.DWORD),
            ("SchedulingClass", wintypes.DWORD),
        ]

    class LimitesEstendidos(ctypes.Structure):
        _fields_ = [
            ("BasicLimitInformation", LimitesBasicos),
            ("IoInfo", ContadoresIO),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateJobObjectW.restype = wintypes.HANDLE
    kernel32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    job = kernel32.CreateJobObjectW(None, None)
    limites = LimitesEstendidos()
    basicos = limites.BasicLimitInformation
    basicos.LimitFlags = (
        _JOB_LIMITE_TEMPO_PROCESSO | _JOB_LIMITE_PROCESSOS_ATIVOS | _JOB_LIMITE_MEMORIA_PROCESSO | _JOB_MATAR_AO_FECHAR
    )
    basicos.PerProcessUserTimeLimit = LIMITE_CPU_SEGUNDOS * _UNIDADES_100NS_POR_SEGUNDO
    basicos.ActiveProcessLimit = 1
    limites.ProcessMemoryLimit = LIMITE_MEMORIA_BYTES
    ok = job and kernel32.SetInformationJobObject(
        job, _JOB_INFO_LIMITES_ESTENDIDOS, ctypes.byref(limites), ctypes.sizeof(limites)
    )
    if not ok:
        raise OSError(ctypes.get_last_error(), "não foi possível criar o Job Object de limites")
    return kernel32, job


def _iniciar_limitado(comando: list[str], pasta: str) -> tuple[subprocess.Popen, object]:
    """Popen com limites: rlimit no Linux; Job Object no Windows (criado suspenso,
    colocado no job e só então liberado, para não rodar nem 1 instrução sem limite)."""
    opcoes = {
        "cwd": pasta,
        "stdin": subprocess.PIPE,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
        "env": _ambiente_minimo(),
    }
    if os.name != "nt":
        # os workers são processos (ProcessPoolExecutor), não threads: preexec_fn é seguro aqui
        return subprocess.Popen(comando, preexec_fn=_limites, **opcoes), None  # noqa: PLW1509
    import ctypes

    kernel32, job = _job_do_windows()
    proc = subprocess.Popen(comando, creationflags=_CRIAR_SUSPENSO, **opcoes)
    handle = ctypes.c_void_p(int(proc._handle))
    if not kernel32.AssignProcessToJobObject(job, handle) or ctypes.WinDLL("ntdll").NtResumeProcess(handle) != 0:
        proc.kill()
        kernel32.CloseHandle(job)
        raise OSError(ctypes.get_last_error(), "não foi possível limitar o processo filho")
    return proc, (kernel32, job)


def executar(
    arquivos: dict[str, str], comando: list[str], entrada: str = "", timeout: int = LIMITE_CPU_SEGUNDOS
) -> tuple[bool, str]:
    """Escreve os arquivos num diretório temporário e roda o comando com limites de
    tempo, memória e (no Windows) 1 processo só.

    ATENÇÃO: limites não são um sandbox (não bloqueiam rede nem acesso a arquivos).
    Em produção, rode dentro de um container Docker sem rede.
    """
    with tempfile.TemporaryDirectory() as tmp:
        for nome, conteudo in arquivos.items():
            Path(tmp, nome).write_text(conteudo, encoding="utf-8")
        proc, job = _iniciar_limitado([_interpretador(), "-E", "-s", *comando], tmp)
        try:
            saida, _ = proc.communicate(entrada, timeout=timeout)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            return False, "timeout"
        finally:
            if job:
                kernel32, handle = job
                kernel32.CloseHandle(handle)  # mata qualquer processo que tenha sobrado no job
        return proc.returncode == 0, saida


def formatar(codigo: str) -> str | None:
    """Normaliza quebras de linha/tabs e aplica black. None se não formatar."""
    codigo = codigo.replace("\r\n", "\n").replace("\t", "    ")
    try:
        import black
    except ImportError:
        exe = shutil.which("black")
        if not exe:
            raise SystemExit("black não encontrado: rode `pip install -r requirements.txt`") from None
        proc = subprocess.run([exe, "-q", "-"], input=codigo, capture_output=True, text=True, check=False)
        return proc.stdout if proc.returncode == 0 else None
    try:
        return black.format_str(codigo, mode=black.Mode())
    except Exception:  # noqa: BLE001 (código que o black não entende, ex.: Python 2)
        return None


def normalizar(codigo: str) -> str | None:
    """ast.unparse + black: a mesma forma que o código mutado terá.

    Entrada e saída do dataset 3 passam por aqui, para diferirem só nos
    problemas injetados (unparse descarta comentários e aspas originais).
    """
    arvore = parse_seguro(codigo)
    return None if arvore is None else formatar(ast.unparse(arvore) + "\n")


def contar_linhas(codigo: str) -> int:
    return sum(1 for linha in codigo.splitlines() if linha.strip())


# --------------------------------------------------------------------------
# Deduplicação e similaridade
# --------------------------------------------------------------------------

NOMES_FIXOS = set(dir(builtins)) | set(keyword.kwlist)


def tokens_normalizados(codigo: str) -> list[str]:
    """Tokens com identificadores/literais anonimizados (builtins e keywords ficam)."""
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(codigo).readline))
    except (tokenize.TokenError, SyntaxError):
        return []
    saida = []
    for t in tokens:
        if t.type == tokenize.NAME:
            saida.append(t.string if t.string in NOMES_FIXOS else "ID")
        elif t.type == tokenize.NUMBER:
            saida.append("NUM")
        elif t.type == tokenize.STRING:
            saida.append("STR")
        elif t.type in (tokenize.OP, tokenize.INDENT, tokenize.DEDENT):
            saida.append(t.string or tokenize.tok_name[t.type])
    return saida


def impressao_digital(codigo: str) -> str:
    """Hash dos tokens normalizados: igual para códigos que só diferem em nomes/literais."""
    return hashlib.sha1(" ".join(tokens_normalizados(codigo)).encode()).hexdigest()


def similaridade(tokens_a: list[str], tokens_b: list[str]) -> float:
    return difflib.SequenceMatcher(None, tokens_a, tokens_b, autojunk=False).ratio()


# --------------------------------------------------------------------------
# Splits e arquivos
# --------------------------------------------------------------------------

SPLITS = (("train", 0.9), ("val", 0.05), ("test", 0.05))
_ESCALA_HASH = 0xFFFFFFFF
_DIGITOS_HASH = 8


def split_de(chave: str) -> str:
    """Split estável derivado do id do problema: o mesmo problema cai no mesmo
    split nos 3 datasets, evitando vazamento entre treino e teste."""
    fracao = int(hashlib.sha1(chave.encode()).hexdigest()[:_DIGITOS_HASH], 16) / _ESCALA_HASH
    acumulado = 0.0
    for nome, peso in SPLITS:
        acumulado += peso
        if fracao < acumulado:
            return nome
    return SPLITS[-1][0]


def remover_vazamento(registros: list[dict], chave_split, codigo_de, dividir=split_de) -> tuple[list[dict], int]:
    """Tira de val/test o código que já aparece num split anterior (mesma impressão digital).

    O split é por problema, mas soluções quase idênticas de problemas diferentes
    ainda vazariam do treino para o teste. Devolve (registros, quantos saíram).
    """
    ordem = {nome: i for i, (nome, _) in enumerate(SPLITS)}
    splits = [dividir(chave_split(r)) for r in registros]
    dono: dict[str, str] = {}
    fora = set()
    for i in sorted(range(len(registros)), key=lambda i: ordem[splits[i]]):
        digital = impressao_digital(codigo_de(registros[i]))
        if dono.setdefault(digital, splits[i]) != splits[i]:
            fora.add(i)
    return [r for i, r in enumerate(registros) if i not in fora], len(fora)


def caminho_split(caminho_base: str | Path, sufixo: str) -> Path:
    base = Path(caminho_base)
    return base.parent / f"{base.name.removesuffix('.jsonl')}.{sufixo}.jsonl"


# Dificuldade declarada pelo APPS: no teto de estilo, as mais fáceis ficam primeiro.
ORDEM_NIVEL = {"introductory": 0, "interview": 1, "competition": 2}
NIVEL_DESCONHECIDO = 1


def limitar_apps(registros: list[dict], max_frac: float, stats: Counter, texto=lambda r: r["output"]) -> list[dict]:
    """APPS em no máximo max_frac do total (estilo do jogo): ficam os problemas mais fáceis
    (meta.nivel) e, no mesmo nível, os de `texto` mais curto (o enunciado)."""
    if max_frac >= 1:
        return registros
    chave = lambda r: (ORDEM_NIVEL.get(r["meta"].get("nivel"), NIVEL_DESCONHECIDO), len(texto(r)))  # noqa: E731
    apps = sorted((r for r in registros if r["meta"]["fonte"] == "apps"), key=chave)
    outros = [r for r in registros if r["meta"]["fonte"] != "apps"]
    # apps / (outros + apps) <= frac  ->  apps <= outros * frac / (1 - frac)
    limite = int(len(outros) * max_frac / (1 - max_frac))
    stats["x_apps_acima_da_fracao"] += max(0, len(apps) - limite)
    return outros + apps[:limite]


def escrever_splits(caminho_base: str | Path, registros, chave_split, dividir=split_de) -> Counter:
    """Escreve <base>.train/.val/.test.jsonl. Devolve a contagem por split.

    `dividir` recebe a chave e devolve o split (padrão: split_de, igual nos 3 datasets).
    """
    Path(caminho_base).parent.mkdir(parents=True, exist_ok=True)
    arquivos = {s: caminho_split(caminho_base, s).open("w", encoding="utf-8") for s, _ in SPLITS}
    contagem = Counter()
    try:
        for registro in registros:
            split = dividir(chave_split(registro))
            arquivos[split].write(json.dumps(registro, ensure_ascii=False) + "\n")
            contagem[split] += 1
    finally:
        for arquivo in arquivos.values():
            arquivo.close()
    return contagem


def escrever_jsonl(caminho: str | Path, registros) -> int:
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    total = 0
    with caminho.open("w", encoding="utf-8") as arquivo:
        for registro in registros:
            arquivo.write(json.dumps(registro, ensure_ascii=False) + "\n")
            total += 1
    return total


def ler_jsonl(caminho: str | Path) -> list[dict]:
    with Path(caminho).open(encoding="utf-8") as arquivo:
        return [json.loads(linha) for linha in arquivo if linha.strip()]


# --------------------------------------------------------------------------
# Paralelismo e console
# --------------------------------------------------------------------------


def mapear(funcao, itens, workers: int):
    """map() em processos, preservando a ordem, com poucas tarefas na memória por vez.

    workers<=1 roda no processo atual.
    """
    if workers <= 1:
        yield from map(funcao, itens)
        return
    opcoes = {"max_tasks_per_child": TAREFAS_POR_WORKER} if sys.version_info >= (3, 11) else {}
    with ProcessPoolExecutor(max_workers=workers, **opcoes) as pool:
        pendentes: deque = deque()
        for item in itens:
            pendentes.append(pool.submit(funcao, item))
            if len(pendentes) >= workers * TAREFAS_EM_ANDAMENTO_POR_WORKER:
                yield pendentes.popleft().result()
        while pendentes:
            yield pendentes.popleft().result()


def workers_padrao() -> int:
    return max(1, (os.cpu_count() or 2) // FRACAO_NUCLEOS)


def configurar_console() -> None:
    """UTF-8 no stdout (o console do Windows usa cp1252 e estraga acentos e ⟦⟧)."""
    for fluxo in (sys.stdout, sys.stderr):
        if hasattr(fluxo, "reconfigure"):
            fluxo.reconfigure(encoding="utf-8")
