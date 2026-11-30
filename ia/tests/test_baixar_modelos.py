"""Testes das estratégias de origem do baixar_modelos.py (não acessam a rede)."""

import pytest

from baixar_modelos import OrigemHuggingFace, OrigemKaggle, origem_de

KAGGLE = "https://www.kaggle.com/api/v1/datasets/download/dono/modelos/injetora.gguf"


def test_kaggle_sem_versao_usa_a_mais_recente():
    origem = origem_de("kaggle:dono/modelos")
    assert isinstance(origem, OrigemKaggle)
    assert origem.url("injetora.gguf") == KAGGLE


def test_kaggle_com_versao_fixa_o_numero():
    assert origem_de("kaggle:dono/modelos@2").url("injetora.gguf") == KAGGLE + "?datasetVersionNumber=2"


def test_hugging_face_com_e_sem_prefixo():
    for texto in ("hf:usuario/modelos", "usuario/modelos"):
        origem = origem_de(texto)
        assert isinstance(origem, OrigemHuggingFace)
        assert origem.url("a.gguf") == "https://huggingface.co/usuario/modelos/resolve/main/a.gguf"


def test_hugging_face_com_revisao():
    url = origem_de("hf:usuario/modelos@v1.0").url("a.gguf")
    assert url == "https://huggingface.co/usuario/modelos/resolve/v1.0/a.gguf"


@pytest.mark.parametrize(
    "texto",
    ["s3:dono/modelos", "kaggle:modelos", "kaggle:dono/modelos/extra", "kaggle:dono/modelos@ultima", "hf:modelos"],
)
def test_origem_invalida_para_antes_de_baixar(texto):
    with pytest.raises(SystemExit, match="origem inválida"):
        origem_de(texto)
