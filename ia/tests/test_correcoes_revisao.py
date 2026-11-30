"""Regras apontadas na revisão: gabarito com uma categoria por linha, filtro de Python 2 e assinatura pelo nome."""

from common import Achado
from fontes import PYTHON2_RE, _assinatura_de
from validar import _conferir_gabarito

CATEGORIAS = {"nome_generico", "codigo_morto", "magic_values"}


def _achados(linhas_por_categoria: dict[str, list[int]]) -> list[Achado]:
    return [Achado(categoria, linha, "teste") for categoria, linhas in linhas_por_categoria.items() for linha in linhas]


def test_gabarito_com_3_categorias_em_3_linhas_passa():
    achados = _achados({"nome_generico": [1], "codigo_morto": [2], "magic_values": [3]})
    assert _conferir_gabarito(CATEGORIAS, achados) == ""


def test_gabarito_com_mais_de_6_linhas_e_descartado():
    achados = _achados({"nome_generico": [1, 2, 3, 4, 5], "codigo_morto": [6], "magic_values": [7]})
    assert _conferir_gabarito(CATEGORIAS, achados).startswith("fora_da_faixa_de_linhas")


def test_linha_com_duas_categorias_e_descartada():
    achados = _achados({"nome_generico": [1], "codigo_morto": [1, 2], "magic_values": [3]})
    assert _conferir_gabarito(CATEGORIAS, achados) == "linha_com_duas_categorias"


def test_filtro_de_python_2_so_pega_python_2():
    assert PYTHON2_RE.match("Python (2.7.6)")
    assert PYTHON2_RE.match("PyPy2 (5.6.0)")
    assert not PYTHON2_RE.match("Python (3.2.3)")
    assert not PYTHON2_RE.match("PyPy3 (2.4.0)")


def test_assinatura_compara_o_nome_inteiro():
    codigo = "def sum(a, b):\n    return a + b\n\n\ndef sum_list(xs):\n    return 0\n"
    assert _assinatura_de(codigo, "assert sum_list([1, 2]) == 3") == "def sum_list(xs):"
    assert _assinatura_de(codigo, "assert sum(1, 2) == 3") == "def sum(a, b):"
