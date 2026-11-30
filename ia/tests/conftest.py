"""Deixa os testes importarem os módulos da pasta ia/ (que não é um pacote instalado)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
