"""Validações do pipeline de produção (o "auditor" do CLAUDE.md).

    IA 1 -> contexto com exemplos executáveis
    IA 2 -> N soluções; exemplos_por_consenso(contexto, solucoes) troca as saídas dos exemplos
            pelas que a maioria produz (a IA 1 erra saídas com frequência)
         -> validar_solucao(contexto, codigo)            aceita só código limpo que passa nos exemplos
    IA 3 -> auditar_desafio(contexto, limpo, saida_ia3)  declarado == encontrado, senão descarta

O gabarito publicado vem SEMPRE de analisar(), nunca das marcações do modelo.

Uso (um desafio):
    python validar.py --contexto ctx.txt --limpo limpo.py --saida-ia3 saida.txt
"""

from __future__ import annotations

import argparse
import ast
import json
import re
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path

from common import (
    analisar,
    categorias_de,
    codigo_comentado_longo,
    configurar_console,
    confirmados,
    duvidas,
    executar,
    formatar,
    gabarito,
    parse_seguro,
    remover_marcacoes,
    resumo_achados,
    sugestoes,
)
from fontes import verificar_asserts, verificar_io

SECAO_EXEMPLOS = "\nExamples:\n"
PREFIXO_ASSERT = "assert "
EXEMPLO_IO_RE = re.compile(r"Input:\n(.*?)\nOutput:\n(.*?)(?=\nInput:\n|\Z)", re.S)
MIN_CATEGORIAS, MAX_CATEGORIAS = 3, 6  # regra de negócio 2
# O jogo marca um problema por linha, de 3 a 6 linhas (backend/src/lib/ia-conversao.ts).
MIN_LINHAS, MAX_LINHAS = 3, 6
# Consenso dos exemplos: quantas soluções independentes precisam dar as mesmas saídas.
MIN_CONCORDANCIA = 2
# Com saídas todas iguais em pelo menos tantos exemplos, uma constante passaria (exemplos_triviais).
MIN_EXEMPLOS_SAIDA_CONSTANTE = 2
LIMITE_EXECUCAO = 10  # segundos por execução
MARCA_RESULTADO = "@@revcode-resultado@@"
ERRO = "!erro"

APROVADO, REVISAO_OBRIGATORIA, DESCARTADO = "aprovado", "revisao_obrigatoria", "descartado"


@dataclass
class Resultado:
    status: str
    motivo: str = ""
    codigo: str = ""
    gabarito: list[dict] = field(default_factory=list)
    sugestoes: list[dict] = field(default_factory=list)


def exemplos_do_contexto(contexto: str) -> dict:
    """Extrai os exemplos executáveis que a IA 1 escreveu no contexto."""
    secao = contexto.split(SECAO_EXEMPLOS, 1)[1] if SECAO_EXEMPLOS in contexto else ""
    asserts = [linha for linha in secao.splitlines() if linha.startswith(PREFIXO_ASSERT)]
    if asserts:
        return {"tipo": "assert", "asserts": asserts}
    casos = [[entrada + "\n", saida + "\n"] for entrada, saida in EXEMPLO_IO_RE.findall(secao)]
    return {"tipo": "io", "casos": casos} if casos else {}


def _expressao(fonte: str) -> str | None:
    try:
        return ast.dump(ast.parse(fonte, mode="eval").body)
    except SyntaxError:
        return None


def _argumentos(chamada: str) -> list[str]:
    no = parse_seguro(chamada)
    no = no.body[0].value if no and len(no.body) == 1 and isinstance(no.body[0], ast.Expr) else None
    if not isinstance(no, ast.Call):
        return []
    return [ast.dump(a) for a in no.args] + [ast.dump(k.value) for k in no.keywords]


def exemplos_triviais(exemplos: dict) -> str:
    """Motivo se os exemplos não distinguem uma solução de outra (o teste diferencial ficaria cego), senão "".

    - repete_entrada: toda saída é um dos argumentos da chamada (ou, no script, a própria entrada):
      a função identidade passaria;
    - saida_constante: dois ou mais exemplos, todos com a mesma saída: uma constante passaria.
    Asserts que não são `assert f(...) == valor` contam como discriminantes (não dá para saber).
    """
    if exemplos.get("tipo") == "assert":
        pares = [_igualdade(a) for a in exemplos["asserts"]]
        if not pares or None in pares:
            return ""
        esperados = [_expressao(esperado) for _, esperado in pares]
        repete = all(e in _argumentos(chamada) for (chamada, _), e in zip(pares, esperados, strict=True))
    elif exemplos.get("tipo") == "io":
        esperados = [saida.strip() for _, saida in exemplos["casos"]]
        repete = all(saida.strip() == entrada.strip() for entrada, saida in exemplos["casos"])
    else:
        return ""
    if repete:
        return "repete_entrada"
    return "saida_constante" if len(esperados) >= MIN_EXEMPLOS_SAIDA_CONSTANTE and len(set(esperados)) == 1 else ""


def passa_nos_exemplos(exemplos: dict, codigo: str) -> bool:
    if exemplos.get("tipo") == "assert":
        return verificar_asserts(exemplos, codigo, timeout=10)
    if exemplos.get("tipo") == "io":
        return verificar_io(exemplos["casos"], codigo)
    return False


def _igualdade(linha: str) -> tuple[str, str] | None:
    """(chamada, esperado) de `assert <chamada> == <esperado>`."""
    arvore = parse_seguro(linha)
    if arvore is None or len(arvore.body) != 1 or not isinstance(arvore.body[0], ast.Assert):
        return None
    teste = arvore.body[0].test
    if isinstance(teste, ast.Compare) and len(teste.ops) == 1 and isinstance(teste.ops[0], ast.Eq):
        return ast.get_source_segment(linha, teste.left), ast.get_source_segment(linha, teste.comparators[0])
    return None


def _valores_das_chamadas(codigo: str, chamadas: list[str]) -> list[str] | None:
    """repr do valor de cada chamada (ERRO se ela falha), numa execução só da solução."""
    lista = "".join(f"    lambda: ({chamada}),\n" for chamada in chamadas)
    programa = (
        f"{codigo}\n\nfor _chamada in [\n{lista}]:\n    try:\n        _valor = repr(_chamada())\n"
        f"    except Exception:\n        _valor = {ERRO!r}\n    print({MARCA_RESULTADO!r}, _valor)\n"
    )
    ok, saida = executar({"s.py": programa}, ["s.py"], timeout=LIMITE_EXECUCAO)
    valores = [
        linha.removeprefix(MARCA_RESULTADO + " ")
        for linha in saida.splitlines()
        if linha.startswith(MARCA_RESULTADO + " ")
    ]
    return valores if ok and len(valores) == len(chamadas) else None


def _saidas_de_script(codigo: str, entradas: list[str]) -> list[str]:
    saidas = []
    for entrada in entradas:
        ok, saida = executar({"s.py": codigo}, ["s.py"], entrada=entrada, timeout=LIMITE_EXECUCAO)
        saidas.append("\n".join(linha.rstrip() for linha in saida.strip().splitlines()) if ok else ERRO)
    return saidas


def _literal(valor: str) -> bool:
    try:
        ast.literal_eval(valor)
    except (ValueError, SyntaxError, TypeError, MemoryError, RecursionError):
        return False
    return True


def _com_exemplos(contexto: str, secao: str) -> str:
    return contexto.split(SECAO_EXEMPLOS, 1)[0] + SECAO_EXEMPLOS + secao


def _asserts_corrigidos(contexto: str, asserts: list[str], valores: tuple[str, ...]) -> str:
    novos, restantes = [], iter(valores)
    for linha in asserts:
        par = _igualdade(linha)
        novos.append(f"assert {par[0]} == {next(restantes)}" if par else linha)
    return _com_exemplos(contexto, "\n".join(novos))


def _casos_corrigidos(contexto: str, casos: list[list[str]], saidas: tuple[str, ...]) -> str:
    entradas = [entrada.rstrip("\n") for entrada, _ in casos]
    blocos = [f"Input:\n{entrada}\nOutput:\n{saida}" for entrada, saida in zip(entradas, saidas, strict=True)]
    return _com_exemplos(contexto, "\n".join(blocos))


def exemplos_por_consenso(contexto: str, solucoes: list[str]) -> tuple[str, list[int]] | None:
    """Troca as saídas dos exemplos pelas que a maioria das soluções produz.

    A IA 1 escreve o enunciado e as ENTRADAS dos exemplos; as saídas que ela inventa erram
    com frequência. Cada solução da IA 2 roda nas entradas; o vetor de saídas mais comum
    (com pelo menos MIN_CONCORDANCIA soluções, sem erro) vira a saída dos exemplos.
    Devolve (contexto corrigido, índices das soluções que concordam), ou None sem consenso.
    """
    exemplos = exemplos_do_contexto(contexto)
    if exemplos.get("tipo") == "assert":
        chamadas = [par[0] for par in map(_igualdade, exemplos["asserts"]) if par]
        vetores = [_valores_das_chamadas(s, chamadas) if chamadas else None for s in solucoes]
    elif exemplos.get("tipo") == "io":
        vetores = [_saidas_de_script(s, [entrada for entrada, _ in exemplos["casos"]]) for s in solucoes]
    else:
        return None
    validos = [(i, tuple(v)) for i, v in enumerate(vetores) if v and ERRO not in v]
    if exemplos["tipo"] == "assert":
        validos = [(i, v) for i, v in validos if all(map(_literal, v))]
    if not validos:
        return None
    vencedor, votos = Counter(v for _, v in validos).most_common(1)[0]
    if votos < MIN_CONCORDANCIA:
        return None
    corrigido = (
        _asserts_corrigidos(contexto, exemplos["asserts"], vencedor)
        if exemplos["tipo"] == "assert"
        else _casos_corrigidos(contexto, exemplos["casos"], vencedor)
    )
    return corrigido, [i for i, v in validos if v == vencedor]


def validar_solucao(contexto: str, codigo: str) -> Resultado:
    """IA 2: o código tem que formatar, passar nos exemplos e não ter NENHUM achado."""
    exemplos = exemplos_do_contexto(contexto)
    formatado = formatar(codigo)
    if not exemplos:
        return Resultado(DESCARTADO, "contexto_sem_exemplos_executaveis")
    if formatado is None:
        return Resultado(DESCARTADO, "nao_formata")
    if not passa_nos_exemplos(exemplos, formatado):
        return Resultado(DESCARTADO, "falha_nos_exemplos", formatado)
    achados = analisar(formatado, contexto)
    if achados is None:
        return Resultado(DESCARTADO, "nao_parseia", formatado)
    if achados:
        return Resultado(DESCARTADO, "nao_limpo", formatado, gabarito(achados), resumo_achados(achados))
    return Resultado(APROVADO, "", formatado)


def _conferir_gabarito(declaradas: set[str], achados) -> str:
    """Motivo de descarte (vazio se o gabarito é indiscutível)."""
    if duvidas(achados):
        return "achado_ambiguo"
    encontradas = categorias_de(achados)
    if declaradas != encontradas:
        faltando = sorted(encontradas - declaradas)
        sobrando = sorted(declaradas - encontradas)
        return f"declarado_diferente_do_encontrado: nao_declarado={faltando} inexistente={sobrando}"
    if not MIN_CATEGORIAS <= len(encontradas) <= MAX_CATEGORIAS:
        return f"fora_da_faixa: {len(encontradas)} categorias"
    return _conferir_linhas(achados)


def _conferir_linhas(achados) -> str:
    """O gabarito do jogo tem uma categoria por linha e de 3 a 6 linhas: o que não cabe seria recusado na importação."""
    por_linha: dict[int, set[str]] = {}
    for achado in confirmados(achados):
        por_linha.setdefault(achado.linha, set()).add(achado.categoria)
    if any(len(categorias) > 1 for categorias in por_linha.values()):
        return "linha_com_duas_categorias"
    if not MIN_LINHAS <= len(por_linha) <= MAX_LINHAS:
        return f"fora_da_faixa_de_linhas: {len(por_linha)} linhas"
    return ""


def auditar_desafio(contexto: str, codigo_limpo: str, saida_ia3: str) -> Resultado:
    """IA 3: remove as marcações, confere comportamento e compara declarado x encontrado."""
    exibido, marcas = remover_marcacoes(saida_ia3)
    exibido = formatar(exibido)
    exemplos = exemplos_do_contexto(contexto)
    if exibido is None:
        return Resultado(DESCARTADO, "nao_formata")
    # teste diferencial: limpo e problemático precisam passar nos mesmos exemplos (regra 4)
    if not (passa_nos_exemplos(exemplos, codigo_limpo) and passa_nos_exemplos(exemplos, exibido)):
        return Resultado(DESCARTADO, "comportamento_diferente_ou_sem_exemplos", exibido)
    achados = analisar(exibido, contexto)
    if achados is None:
        return Resultado(DESCARTADO, "nao_parseia", exibido)
    motivo = _conferir_gabarito({m["categoria"] for m in marcas}, achados) or (
        "codigo_comentado_longo" if codigo_comentado_longo(achados) else ""
    )
    if motivo:
        return Resultado(DESCARTADO, motivo, exibido, gabarito(achados), resumo_achados(achados))
    status = REVISAO_OBRIGATORIA if sugestoes(achados) else APROVADO
    return Resultado(status, "", exibido, gabarito(confirmados(achados)), resumo_achados(achados))


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--contexto", required=True, help="arquivo com o contexto gerado pela IA 1")
    ap.add_argument("--limpo", required=True, help="arquivo com a solução limpa (IA 2)")
    ap.add_argument("--saida-ia3", help="arquivo com a saída marcada da IA 3 (sem ele, valida só a IA 2)")
    args = ap.parse_args()
    contexto = Path(args.contexto).read_text(encoding="utf-8")
    limpo = Path(args.limpo).read_text(encoding="utf-8")
    resultado = validar_solucao(contexto, limpo)
    if args.saida_ia3 and resultado.status == APROVADO:
        resultado = auditar_desafio(contexto, resultado.codigo, Path(args.saida_ia3).read_text(encoding="utf-8"))
    print(json.dumps(asdict(resultado), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
