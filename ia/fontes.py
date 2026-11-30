"""Leitores das fontes públicas: MBPP, Exercism (trilha Python), Project CodeNet e APPS.

Todos devolvem objetos `Problema`, usados pelos 3 scripts de dataset.
O texto exibido ao jogador (enunciado, cabeçalhos, exemplos) fica em inglês.
"""

from __future__ import annotations

import ast
import csv
import html
import json
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Iterator

from common import contar_linhas, executar, parse_seguro

MAX_CHARS_ENUNCIADO = 2000
MAX_CHARS_EXEMPLO = 300
MAX_EXEMPLOS = 3
MAX_EXEMPLOS_IO = 2
MIN_FRACAO_ASCII = 0.95
TOLERANCIA_FLOAT = 1e-5  # erro relativo/absoluto aceito pelos juízes de competição

# Ordem importa: a primeira regra que casar define a operação.
OPERACOES = [
    ("ordenar", r"\b(sort|order|rank)"),
    ("contar", r"\b(count|how many|number of|frequency)"),
    ("validar", r"\b(check|whether|is valid|validate|verify|determine if)"),
    ("filtrar", r"\b(filter|remove|extract|select|delete)"),
    ("buscar", r"\b(find|search|max|min|largest|smallest|longest|shortest)"),
    ("transformar", r"\b(convert|replace|reverse|split|join|format|encode|decode|translate)"),
    ("calcular", r"\b(sum|total|calculate|compute|average|product|add)"),
]

# Dificuldade calculada da solução de referência (e não fixa por fonte, o que
# vazaria a fonte para o modelo): pontos -> nível 1..5.
LINHAS_POR_PONTO = 6
LIMITES_DIFICULDADE = (2, 4, 6, 9)  # pontos < limite[i] -> nível i+1
PONTOS_RECURSAO = 2

# unittest -> assert simples (exemplos executáveis, exibíveis ao jogador)
ASSERCOES_BINARIAS = {
    "assertEqual": ast.Eq,
    "assertNotEqual": ast.NotEq,
    "assertIs": ast.Is,
    "assertIsNot": ast.IsNot,
    "assertIn": ast.In,
    "assertNotIn": ast.NotIn,
}
ASSERCOES_UNARIAS = {"assertTrue", "assertFalse", "assertIsNone", "assertIsNotNone"}


@dataclass
class Problema:
    fonte: str
    id: str
    enunciado: str
    exemplos: list[str] = field(default_factory=list)
    assinatura: str | None = None
    solucoes: list[str] = field(default_factory=list)
    teste: dict = field(default_factory=dict)  # {"tipo": "assert"|"unittest"|"io", ...}
    nivel: str = ""  # dificuldade declarada pela fonte (APPS: introductory, interview, competition)
    # asserts ainda não executados; preparar_exemplos() move os válidos para `exemplos`
    exemplos_candidatos: list[str] = field(default_factory=list)

    @property
    def operacao(self) -> str:
        texto = self.enunciado.lower()
        for nome, padrao in OPERACOES:
            if re.search(padrao, texto):
                return nome
        return "outro"

    @property
    def perfil(self) -> dict:
        perfil = perfil_do_codigo(self.solucoes[0]) if self.solucoes else PERFIL_VAZIO
        if self.teste.get("tipo") == "io":  # o contrato é stdin/stdout, mesmo que a solução use funções
            return {**perfil, "formato": "script"}
        return perfil

    def texto_contexto(self) -> str:
        """Texto do contexto: é a SAÍDA do dataset 1 e a ENTRADA do dataset 2."""
        partes = [self.enunciado.strip()]
        if self.assinatura:
            partes.append("Signature:\n" + self.assinatura)
        if self.exemplos:
            partes.append("Examples:\n" + "\n".join(self.exemplos))
        return "\n\n".join(partes)

    def tags(self) -> str:
        """Entrada do dataset 1 (o que o modelo recebe para gerar o contexto)."""
        p = self.perfil
        return f"<op>{self.operacao} <dif>{p['dificuldade']} <formato>{p['formato']} <usa>{','.join(p['usa'])}"

    def verificar(self, codigo: str, timeout: int = 10) -> bool:
        """True se o código resolve o problema (roda os testes da fonte)."""
        tipo = self.teste.get("tipo")
        if tipo == "assert":
            return verificar_asserts(self.teste, codigo, timeout)
        if tipo == "unittest":
            return verificar_unittest(self.teste, codigo, timeout)
        if tipo == "io":
            return verificar_io(self.teste["casos"], codigo, timeout)
        return False


def verificar_asserts(teste: dict, codigo: str, timeout: int) -> bool:
    programa = f"{teste.get('setup', '')}\n{codigo}\n\n" + "\n".join(teste["asserts"]) + "\n"
    ok, _ = executar({"s.py": programa}, ["s.py"], timeout=timeout)
    return ok


def verificar_unittest(teste: dict, codigo: str, timeout: int) -> bool:
    arquivos = {teste["arquivo_solucao"]: codigo, teste["arquivo_teste"]: teste["codigo_teste"]}
    modulo = teste["arquivo_teste"].removesuffix(".py")
    ok, _ = executar(arquivos, ["-m", "unittest", "-q", modulo], timeout=timeout)
    return ok


def verificar_io(casos: list[list[str]], codigo: str, timeout: int = 10) -> bool:
    for entrada, esperado in casos:
        ok, saida = executar({"s.py": codigo}, ["s.py"], entrada=entrada, timeout=timeout)
        if not ok or not saidas_equivalentes(saida, esperado):
            return False
    return True


def saidas_equivalentes(obtida: str, esperada: str) -> bool:
    """Compara token a token; números reais valem com erro de até 1e-5, como nos juízes."""
    tokens_obtidos, tokens_esperados = obtida.split(), esperada.split()
    return len(tokens_obtidos) == len(tokens_esperados) and all(
        _tokens_equivalentes(a, b) for a, b in zip(tokens_obtidos, tokens_esperados, strict=True)
    )


def _tokens_equivalentes(obtido: str, esperado: str) -> bool:
    if obtido == esperado:
        return True
    try:
        a, b = float(obtido), float(esperado)
    except ValueError:
        return False
    return abs(a - b) <= TOLERANCIA_FLOAT * max(1.0, abs(b))


# --------------------------------------------------------------------------
# Perfil da solução de referência: dificuldade, formato e recursos usados
# --------------------------------------------------------------------------

PERFIL_VAZIO = {"dificuldade": 1, "formato": "?", "usa": []}

RECURSOS = {
    "lista": (ast.List, ast.ListComp),
    "dict": (ast.Dict, ast.DictComp),
    "set": (ast.Set, ast.SetComp),
    "loop": (ast.For, ast.While),
    "compreensao": (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp),
    "excecao": (ast.Try, ast.Raise),
    "fstring": (ast.JoinedStr,),
}
CHAMADAS_RECURSO = {
    "ordenacao": {"sorted", "sort"},
    "string": {"split", "join", "strip", "upper", "lower", "replace", "startswith", "endswith"},
    "matematica": {"sqrt", "gcd", "floor", "ceil", "pow", "abs", "log"},
}


def _nome_chamado(no: ast.Call) -> str | None:
    if isinstance(no.func, ast.Name):
        return no.func.id
    if isinstance(no.func, ast.Attribute):
        return no.func.attr
    return None


def _formato(arvore: ast.Module) -> str:
    if any(isinstance(n, ast.ClassDef) for n in arvore.body):
        return "classe"
    if any(isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) for n in arvore.body):
        return "funcao"
    return "script"


def _eh_recursiva(arvore: ast.Module) -> bool:
    for func in ast.walk(arvore):
        if isinstance(func, ast.FunctionDef) and any(
            isinstance(n, ast.Call) and _nome_chamado(n) == func.name for n in ast.walk(func)
        ):
            return True
    return False


def _profundidade(no: ast.AST, atual: int = 0) -> int:
    blocos = (ast.If, ast.For, ast.While, ast.Try, ast.With)
    filhos = [_profundidade(f, atual + isinstance(f, blocos)) for f in ast.iter_child_nodes(no)]
    return max(filhos, default=atual)


def _recursos(arvore: ast.Module) -> list[str]:
    usados = set()
    chamadas = {_nome_chamado(n) for n in ast.walk(arvore) if isinstance(n, ast.Call)}
    for no in ast.walk(arvore):
        usados.update(nome for nome, tipos in RECURSOS.items() if isinstance(no, tipos))
    usados.update(nome for nome, funcoes in CHAMADAS_RECURSO.items() if chamadas & funcoes)
    if _eh_recursiva(arvore):
        usados.add("recursao")
    return sorted(usados)


def perfil_do_codigo(codigo: str) -> dict:
    arvore = parse_seguro(codigo)
    if arvore is None:
        return PERFIL_VAZIO
    funcoes = sum(isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) for n in ast.walk(arvore))
    pontos = (
        contar_linhas(codigo) / LINHAS_POR_PONTO
        + _profundidade(arvore)
        + max(0, funcoes - 1)
        + PONTOS_RECURSAO * _eh_recursiva(arvore)
    )
    nivel = 1 + sum(pontos >= limite for limite in LIMITES_DIFICULDADE)
    return {"dificuldade": nivel, "formato": _formato(arvore), "usa": _recursos(arvore)}


# --------------------------------------------------------------------------
# Exemplos executáveis
# --------------------------------------------------------------------------

_SCRIPT_FILTRO = """
{setup}
{solucao}

_CANDIDATOS = {candidatos!r}
_aprovados = []
for _indice, _fonte in enumerate(_CANDIDATOS):
    try:
        exec(_fonte, globals())
        _aprovados.append(_indice)
    except BaseException:
        pass
print(_aprovados)
"""


def preparar_exemplos(problema: Problema) -> Problema:
    """Preenche `exemplos` com os candidatos que passam na solução de referência.

    Executa código, por isso os scripts chamam em paralelo (common.mapear).
    """
    if problema.exemplos_candidatos and problema.solucoes:
        problema.exemplos = filtrar_exemplos_validos(
            problema.exemplos_candidatos, problema.solucoes[0], problema.teste.get("setup", "")
        )
        problema.exemplos_candidatos = []
    return problema


def filtrar_exemplos_validos(
    candidatos: list[str], solucao: str, setup: str = "", maximo: int = MAX_EXEMPLOS
) -> list[str]:
    """Mantém só os asserts curtos que passam na solução de referência (uma execução só)."""
    curtos = [c for c in dict.fromkeys(candidatos) if len(c) <= MAX_CHARS_EXEMPLO]
    return asserts_aprovados(curtos, solucao, setup)[:maximo]


def asserts_aprovados(candidatos: list[str], solucao: str, setup: str = "") -> list[str]:
    """Os candidatos que passam na solução, na ordem original (uma execução só)."""
    if not candidatos:
        return []
    script = _SCRIPT_FILTRO.format(setup=setup, solucao=solucao, candidatos=candidatos)
    ok, saida = executar({"s.py": script}, ["s.py"])
    if not ok:
        return []
    try:
        aprovados = ast.literal_eval(saida.strip().splitlines()[-1])
    except (ValueError, SyntaxError, IndexError):
        return []
    return [candidatos[i] for i in aprovados]


def _assert_de_chamada(chamada: ast.Call) -> str | None:
    """self.assertEqual(a, b) -> 'assert a == b' (None se não for convertível)."""
    if not (
        isinstance(chamada.func, ast.Attribute)
        and isinstance(chamada.func.value, ast.Name)
        and chamada.func.value.id == "self"
    ):
        return None
    metodo, args = chamada.func.attr, chamada.args
    if any(isinstance(n, ast.Name) and n.id == "self" for a in args for n in ast.walk(a)):
        return None
    if metodo in ASSERCOES_BINARIAS and len(args) >= 2:  # noqa: PLR2004 (a, b)
        teste = ast.Compare(args[0], [ASSERCOES_BINARIAS[metodo]()], [args[1]])
    elif metodo in ASSERCOES_UNARIAS and args:
        teste = _teste_unario(metodo, args[0])
    else:
        return None
    return ast.unparse(ast.Assert(test=teste))


def _teste_unario(metodo: str, valor: ast.expr) -> ast.expr:
    if metodo == "assertTrue":
        return valor
    if metodo == "assertFalse":
        return ast.UnaryOp(ast.Not(), valor)
    operador = ast.Is() if metodo == "assertIsNone" else ast.IsNot()
    return ast.Compare(valor, [operador], [ast.Constant(None)])


def asserts_do_unittest(codigo_teste: str) -> list[str]:
    arvore = parse_seguro(codigo_teste)
    if arvore is None:
        return []
    convertidos = (_assert_de_chamada(n) for n in ast.walk(arvore) if isinstance(n, ast.Call))
    return [c for c in convertidos if c]


# --------------------------------------------------------------------------
# MBPP, fonte: github.com/google-research/google-research/tree/master/mbpp
# --------------------------------------------------------------------------


IDENTIFICADOR_RE = re.compile(r"[A-Za-z_]\w*")


def _assinatura_de(codigo: str, nomes_usados: str = "") -> str | None:
    arvore = parse_seguro(codigo)
    if arvore is None:
        return None
    defs = [n for n in arvore.body if isinstance(n, (ast.FunctionDef, ast.ClassDef))]
    usados = set(IDENTIFICADOR_RE.findall(nomes_usados))  # nome inteiro: `sum` não casa com `sum_list`
    escolhidas = [d for d in defs if d.name in usados] or defs[-1:]
    linhas = []
    for d in escolhidas:
        if isinstance(d, ast.FunctionDef):
            linhas.append(f"def {d.name}({ast.unparse(d.args)}):")
        else:
            linhas.append(f"class {d.name}:")
    return "\n".join(linhas) or None


def ler_mbpp(caminho_jsonl: str | Path) -> Iterator[Problema]:
    for linha in Path(caminho_jsonl).read_text(encoding="utf-8").splitlines():
        item = json.loads(linha)
        codigo = item["code"].replace("\r\n", "\n").replace("\t", "    ")
        testes = item["test_list"]
        setup = item.get("test_setup_code", "")
        yield Problema(
            fonte="mbpp",
            id=f"mbpp_{item['task_id']}",
            enunciado=item["text"],
            exemplos_candidatos=testes,
            assinatura=_assinatura_de(codigo, " ".join(testes)),
            solucoes=[codigo],
            teste={"tipo": "assert", "setup": setup, "asserts": testes + item.get("challenge_test_list", [])},
        )


# --------------------------------------------------------------------------
# Exercism  (git clone https://github.com/exercism/python)
# --------------------------------------------------------------------------


def _arquivos_exercism(pasta: Path) -> dict[str, str] | None:
    meta_arq = pasta / ".meta" / "config.json"
    if not meta_arq.exists() or not (pasta / ".docs" / "instructions.md").exists():
        return None
    arquivos = json.loads(meta_arq.read_text(encoding="utf-8")).get("files", {})
    try:
        return {"solucao": arquivos["solution"][0], "teste": arquivos["test"][0], "exemplo": arquivos["example"][0]}
    except (KeyError, IndexError):
        return None


def _enunciado_exercism(pasta: Path) -> str:
    enunciado = (pasta / ".docs" / "instructions.md").read_text(encoding="utf-8")
    extra = pasta / ".docs" / "instructions.append.md"
    if extra.exists():
        enunciado += "\n\n" + extra.read_text(encoding="utf-8")
    return _truncar_em_paragrafo(enunciado, MAX_CHARS_ENUNCIADO)


def _truncar_em_paragrafo(texto: str, limite: int) -> str:
    """Corta no último parágrafo completo antes do limite (não no meio de uma frase)."""
    if len(texto) <= limite:
        return texto
    corte = texto.rfind("\n\n", 0, limite)
    return texto[: corte if corte > 0 else limite].rstrip()


def ler_exercism(caminho_repo: str | Path) -> Iterator[Problema]:
    raiz = Path(caminho_repo)
    config = json.loads((raiz / "config.json").read_text(encoding="utf-8"))
    for ex in config["exercises"]["practice"]:
        if ex.get("status") == "deprecated":
            continue
        pasta = raiz / "exercises" / "practice" / ex["slug"]
        arquivos = _arquivos_exercism(pasta)
        if not arquivos:
            continue
        codigo_teste = (pasta / arquivos["teste"]).read_text(encoding="utf-8")
        stub = (pasta / arquivos["solucao"]).read_text(encoding="utf-8")
        exemplo = (pasta / arquivos["exemplo"]).read_text(encoding="utf-8")
        yield Problema(
            fonte="exercism",
            id=f"exercism_{ex['slug']}",
            enunciado=_enunciado_exercism(pasta),
            exemplos_candidatos=asserts_do_unittest(codigo_teste),
            assinatura=_assinatura_de(stub, stub),
            solucoes=[exemplo],
            teste={
                "tipo": "unittest",
                "arquivo_solucao": arquivos["solucao"],
                "arquivo_teste": arquivos["teste"],
                "codigo_teste": codigo_teste,
            },
        )


# --------------------------------------------------------------------------
# Project CodeNet  (github.com/IBM/Project_CodeNet)
# Aceita o layout completo (data/, metadata/, problem_descriptions/, derived/)
# ou o benchmark Python800 (pXXXXX/*.py, só submissões aceitas) com os
# enunciados de doc/problem_descriptions.tar.gz ao lado.
# --------------------------------------------------------------------------


@dataclass
class Submissao:
    id: str
    codigo: str
    usuario: str | None = None  # só existe no layout completo


class _HtmlParaTexto(HTMLParser):
    QUEBRA_ANTES = {"p", "br", "div", "li", "pre", "h1", "h2", "h3", "h4", "section", "tr"}
    QUEBRA_DEPOIS = {"p", "div", "pre", "h1", "h2", "h3", "h4", "section", "ul", "ol"}

    def __init__(self) -> None:
        super().__init__()
        self.partes: list[str] = []

    def handle_data(self, data: str) -> None:
        self.partes.append(data)

    def handle_starttag(self, tag: str, _attrs) -> None:
        if tag in self.QUEBRA_ANTES:
            self.partes.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in self.QUEBRA_DEPOIS:
            self.partes.append("\n")


def _html_para_texto(trecho_html: str) -> str:
    parser = _HtmlParaTexto()
    parser.feed(trecho_html)
    texto = re.sub(r"[ \t]+", " ", "".join(parser.partes))
    return re.sub(r"\n\s*\n+", "\n\n", texto).strip()


def _eh_ingles(texto: str) -> bool:
    letras = [c for c in texto if c.isalpha()]
    return bool(letras) and sum(c.isascii() for c in letras) / len(letras) > MIN_FRACAO_ASCII


SECAO_INGLES_RE = re.compile(r'<span class="lang-en">(.*?)(?=<span class="lang-|\Z)', re.S | re.I)
AMOSTRA_RE = re.compile(
    r"<h[1-6][^>]*>\s*(sample input|sample output|output for the sample input)[^<]*</h[1-6]>"
    r"\s*<pre[^>]*>(.*?)</pre>",
    re.S | re.I,
)
PONTUACAO_RE = re.compile(r"^Score\s*:.*$", re.M)
# "Python (2.7.6)" e "PyPy2 (5.6.0)" são Python 2; "Python (3.2.3)" e "PyPy3 (2.4.0)" não.
PYTHON2_RE = re.compile(r"^(?:Python\s*\(2\.|PyPy2\b)")


def _secao_em_ingles(pagina: str) -> str:
    """Enunciados do AtCoder trazem japonês e inglês; fica só a seção em inglês."""
    secao = SECAO_INGLES_RE.search(pagina)
    return secao.group(1) if secao else pagina


def _amostras(pagina: str) -> list[list[str]]:
    entradas, saidas = [], []
    for titulo, conteudo in AMOSTRA_RE.findall(pagina):
        texto = html.unescape(re.sub(r"<[^>]+>", "", conteudo)).strip("\n") + "\n"
        (entradas if titulo.lower() == "sample input" else saidas).append(texto)
    return [list(par) for par in zip(entradas, saidas, strict=False)]  # amostra sem par fica de fora


def ler_enunciado_codenet(pagina: str) -> tuple[str, list[list[str]]]:
    """HTML -> (enunciado em inglês sem as amostras, [[entrada, saída], ...])."""
    pagina = _secao_em_ingles(pagina)
    primeira_amostra = AMOSTRA_RE.search(pagina)
    corpo = pagina[: primeira_amostra.start()] if primeira_amostra else pagina
    texto = PONTUACAO_RE.sub("", _html_para_texto(corpo)).strip()
    if not _eh_ingles(texto):
        return "", []
    return _truncar_em_paragrafo(texto, MAX_CHARS_ENUNCIADO), _amostras(pagina)


def _submissoes_codenet(raiz: Path, pid: str, maximo: int) -> list[Submissao]:
    meta = raiz / "metadata" / f"{pid}.csv"
    if not meta.exists():  # Python800
        return [
            Submissao(arq.stem, arq.read_text(encoding="utf-8", errors="ignore"))
            for arq in sorted((raiz / pid).glob("*.py"))[:maximo]
        ]
    subs = []
    with meta.open(encoding="utf-8") as arquivo:
        for row in csv.DictReader(arquivo):
            if row["language"] != "Python" or row["status"] != "Accepted":
                continue
            if PYTHON2_RE.match(row.get("original_language", "")):
                continue  # Python 2
            arq = raiz / "data" / pid / "Python" / f"{row['submission_id']}.{row['filename_ext']}"
            if arq.exists():
                subs.append(
                    Submissao(
                        row["submission_id"], arq.read_text(encoding="utf-8", errors="ignore"), row.get("user_id")
                    )
                )
            if len(subs) >= maximo:
                break
    return subs


def _pasta_descricoes(raiz: Path, caminho_descricoes: str | Path | None) -> Path:
    if caminho_descricoes:
        return Path(caminho_descricoes)
    for candidata in (raiz / "problem_descriptions", raiz.parent / "problem_descriptions"):
        if candidata.is_dir():
            return candidata
    return raiz / "problem_descriptions"


def _ids_codenet(raiz: Path) -> list[str]:
    base = raiz / "data" if (raiz / "data").is_dir() else raiz
    return sorted(p.name for p in base.iterdir() if p.is_dir() and re.fullmatch(r"p\d{5}", p.name))


def _teste_codenet(raiz: Path, pid: str, amostras: list[list[str]]) -> dict:
    io_dir = raiz / "derived" / "input_output" / "data" / pid
    if (io_dir / "input.txt").exists() and (io_dir / "output.txt").exists():
        casos = [[(io_dir / nome).read_text(encoding="utf-8", errors="ignore") for nome in ("input.txt", "output.txt")]]
    else:
        casos = amostras
    return {"tipo": "io", "casos": casos} if casos else {}


def _exemplos_io(casos: list[list[str]]) -> list[str]:
    """Só casos curtos: um exemplo truncado não passaria em solução nenhuma."""
    curtos = [
        (entrada.strip(), saida.strip())
        for entrada, saida in casos
        if len(entrada.strip()) <= MAX_CHARS_EXEMPLO and len(saida.strip()) <= MAX_CHARS_EXEMPLO
    ]
    return [f"Input:\n{entrada}\nOutput:\n{saida}" for entrada, saida in curtos[:MAX_EXEMPLOS_IO]]


def ler_codenet(
    caminho: str | Path,
    max_submissoes: int = 200,
    caminho_descricoes: str | Path | None = None,
    max_problemas: int | None = None,
) -> Iterator[tuple[Problema, list[Submissao]]]:
    """Devolve (problema, [Submissao, ...]) só com submissões aceitas."""
    raiz = Path(caminho)
    descricoes = _pasta_descricoes(raiz, caminho_descricoes)
    for pid in _ids_codenet(raiz)[:max_problemas]:
        pagina_html = descricoes / f"{pid}.html"
        enunciado, amostras = ("", [])
        if pagina_html.exists():
            enunciado, amostras = ler_enunciado_codenet(pagina_html.read_text(encoding="utf-8", errors="ignore"))
        subs = _submissoes_codenet(raiz, pid, max_submissoes)
        if not subs:
            continue
        teste = _teste_codenet(raiz, pid, amostras)
        yield (
            Problema(
                fonte="codenet",
                id=f"codenet_{pid}",
                enunciado=enunciado,
                exemplos=_exemplos_io(teste.get("casos", [])),
                teste=teste,
                solucoes=[subs[0].codigo],
            ),
            subs,
        )


# --------------------------------------------------------------------------
# APPS  (github.com/hendrycks/apps): Codeforces, Codewars, LeetCode, CodeChef,
# AtCoder, Kattis. As soluções NÃO passaram por um juiz (parte delas falha nos
# testes), então só entram depois de rodar nos casos de teste: ver preparar_apps().
# --------------------------------------------------------------------------

FONTES_SEM_JUIZ = {"apps"}  # fontes cujas soluções precisam ser executadas antes de entrar
MAX_CASOS_APPS = 5  # casos de teste usados por problema (a mediana do APPS é 5)
MAX_REFERENCIAS_APPS = 3  # soluções tentadas como referência de cada problema
SECAO_APPS_RE = re.compile(r"^-{3,}\s*([A-Za-z ]*?)\s*-{3,}[ \t]*$", re.M)
FIM_ENUNCIADO_APPS_RE = re.compile(  # "Note"/"Explanation" só como cabeçalho: "Note that..." é enunciado
    r"^[ \t]*(?:-{3,}[ \t]*(?:examples?|sample input|example input|note|explanation)\b"
    r"|(?:#+[ \t]*|\*\*)?(?:examples?|sample input|example input)\b)",
    re.I | re.M,
)
MIN_CHARS_CHAVE_ENUNCIADO = 150  # prefixo normalizado que identifica o mesmo problema em fontes diferentes
LATEX_RE = re.compile(r"\$+([^$\n]+?)\$+")
LATEX_SIMBOLOS = {
    r"\le": "<=",
    r"\leq": "<=",
    r"\ge": ">=",
    r"\geq": ">=",
    r"\ne": "!=",
    r"\neq": "!=",
    r"\cdot": "*",
    r"\times": "x",
    r"\ldots": "...",
    r"\dots": "...",
    r"\cdots": "...",
}
LATEX_SIMBOLO_RE = re.compile(r"\\(?:leq?|geq?|neq?|cdots?|times|l?dots)\b")


def _sem_latex(texto: str) -> str:
    texto = LATEX_RE.sub(lambda m: m.group(1), texto)
    return LATEX_SIMBOLO_RE.sub(lambda m: LATEX_SIMBOLOS[m.group(0)], texto)


def enunciado_apps(texto: str) -> str:
    """Enunciado sem os exemplos (viram `exemplos` executáveis), sem LaTeX e com
    "-----Input-----" -> "Input:". Vazio se não estiver em inglês."""
    corte = FIM_ENUNCIADO_APPS_RE.search(texto)
    corpo = _sem_latex(texto[: corte.start()] if corte else texto)
    corpo = SECAO_APPS_RE.sub(lambda m: f"{m.group(1).strip()}:", corpo)
    corpo = re.sub(r"\n{3,}", "\n\n", corpo).strip()
    return _truncar_em_paragrafo(corpo, MAX_CHARS_ENUNCIADO) if _eh_ingles(corpo) else ""


def _ler_json(arquivo: Path):
    """None se o arquivo não existir ou não for JSON válido (ex.: inteiros gigantes)."""
    if not arquivo.exists():
        return None
    try:
        return json.loads(arquivo.read_text(encoding="utf-8"))
    except ValueError:
        return None


def asserts_candidatos(chamada: str, casos: list[list]) -> list[list[str]]:
    """Por caso de teste, as formas possíveis do assert.

    O APPS às vezes embrulha a saída esperada numa lista ([5] em vez de 5); a
    forma certa é decidida executando uma solução de referência.
    """
    grupos = []
    for argumentos, esperado in casos:
        if not isinstance(argumentos, list):
            continue
        chamada_completa = f"{chamada}({', '.join(repr(a) for a in argumentos)})"
        formas = [f"assert {chamada_completa} == {esperado!r}"]
        if isinstance(esperado, list) and len(esperado) == 1:
            formas.append(f"assert {chamada_completa} == {esperado[0]!r}")
        grupos.append(formas)
    return grupos


def _teste_apps(entradas_saidas: dict, starter: str) -> dict:
    casos = [
        list(par) for par in zip(entradas_saidas.get("inputs", []), entradas_saidas.get("outputs", []), strict=False)
    ][:MAX_CASOS_APPS]
    if not casos:
        return {}
    funcao = entradas_saidas.get("fn_name")
    if funcao:
        chamada = f"Solution().{funcao}" if "class Solution" in starter else funcao
        return {"tipo": "assert", "setup": "", "asserts": [], "candidatos": asserts_candidatos(chamada, casos)}
    if all(isinstance(entrada, str) and isinstance(saida, str) for entrada, saida in casos):
        return {"tipo": "io", "casos": casos}
    return {}


def _assinatura_apps(starter: str) -> str | None:
    linhas = [linha.rstrip().replace("\t", "    ") for linha in starter.splitlines() if linha.strip()]
    return "\n".join(linhas) or None


def _pastas_apps(raiz: Path) -> list[Path]:
    return sorted(
        p for split in ("train", "test") if (raiz / split).is_dir() for p in (raiz / split).iterdir() if p.is_dir()
    )


def chave_enunciado(texto: str) -> str:
    """Identifica o mesmo problema em fontes diferentes (só letras/dígitos do início)."""
    return re.sub(r"[^a-z0-9]", "", texto.lower()).removeprefix("problemstatement")[:MIN_CHARS_CHAVE_ENUNCIADO]


def ids_por_enunciado(problemas) -> dict[str, str]:
    """chave_enunciado -> id, para fontes seguintes reaproveitarem o id do mesmo problema."""
    return {
        chave_enunciado(p.enunciado): p.id
        for p in problemas
        if len(chave_enunciado(p.enunciado)) == MIN_CHARS_CHAVE_ENUNCIADO
    }


def ids_do_codenet(caminho: str | Path | None) -> dict[str, str]:
    if not caminho:
        return {}
    return ids_por_enunciado(p for p, _ in ler_codenet(caminho, max_submissoes=1))


def ler_apps(
    caminho: str | Path,
    max_submissoes: int = 200,
    max_problemas: int | None = None,
    ids_existentes: dict[str, str] | None = None,
) -> Iterator[tuple[Problema, list[Submissao]]]:
    """Devolve (problema, [Submissao, ...]) SEM executar nada.

    Problema que já existe noutra fonte (mesma chave_enunciado em `ids_existentes`)
    herda o id dela: cai no mesmo split, sem vazar entre treino e teste.
    Antes de usar, passe por preparar_apps(): ela escolhe uma solução de referência
    que passa nos testes e fixa os asserts (sem ela, `teste` fica vazio).
    """
    ids_existentes = ids_existentes or {}
    for pasta in _pastas_apps(Path(caminho))[:max_problemas]:
        solucoes = _ler_json(pasta / "solutions.json")
        entradas_saidas = _ler_json(pasta / "input_output.json")
        if not solucoes or not isinstance(entradas_saidas, dict):
            continue
        arquivo_starter = pasta / "starter_code.py"
        starter = arquivo_starter.read_text(encoding="utf-8") if arquivo_starter.exists() else ""
        teste = _teste_apps(entradas_saidas, starter)
        subs = [Submissao(str(i), codigo) for i, codigo in enumerate(solucoes[:max_submissoes])]
        enunciado = enunciado_apps((pasta / "question.txt").read_text(encoding="utf-8"))
        yield (
            Problema(
                fonte="apps",
                enunciado=enunciado,
                id=ids_existentes.get(chave_enunciado(enunciado), f"apps_{pasta.parent.name}_{pasta.name}"),
                assinatura=_assinatura_apps(starter) if entradas_saidas.get("fn_name") else None,
                teste=teste,
                solucoes=[subs[0].codigo],
                nivel=_nivel_apps(pasta),
            ),
            subs,
        )


def _nivel_apps(pasta: Path) -> str:
    metadados = _ler_json(pasta / "metadata.json")
    return metadados.get("difficulty", "") if isinstance(metadados, dict) else ""


def _referencia_io(problema: Problema, subs: list[Submissao]) -> str | None:
    for sub in subs[:MAX_REFERENCIAS_APPS]:
        if verificar_io(problema.teste["casos"], sub.codigo):
            return sub.codigo
    return None


def _referencia_assert(problema: Problema, subs: list[Submissao]) -> tuple[str, list[str]] | None:
    """Primeira solução que passa em TODOS os casos (numa das formas de cada um)."""
    grupos = problema.teste["candidatos"]
    todos = [forma for formas in grupos for forma in formas]
    for sub in subs[:MAX_REFERENCIAS_APPS]:
        aprovados = asserts_aprovados(todos, sub.codigo)
        if grupos and len(aprovados) == len(grupos):
            return sub.codigo, aprovados
    return None


def preparar_apps(problema: Problema, subs: list[Submissao]) -> Problema:
    """Executa soluções do APPS até achar uma referência que passa nos testes.

    Com ela, fixa `solucoes` (perfil/tags), os asserts do teste e os exemplos. Sem
    referência, `teste` fica vazio e o problema não é usado (não dá para verificar).
    """
    tipo = problema.teste.get("tipo")
    if tipo == "io":
        referencia = _referencia_io(problema, subs)
        if referencia is None:
            problema.teste = {}
            return problema
        problema.solucoes, problema.exemplos = [referencia], _exemplos_io(problema.teste["casos"])
    elif tipo == "assert":
        encontrada = _referencia_assert(problema, subs)
        if encontrada is None:
            problema.teste = {}
            return problema
        referencia, asserts = encontrada
        problema.solucoes = [referencia]
        problema.teste = {"tipo": "assert", "setup": "", "asserts": asserts}
        problema.exemplos = [a for a in asserts if len(a) <= MAX_CHARS_EXEMPLO][:MAX_EXEMPLOS]
    return problema
