"""Mede uma das 3 IAs treinadas no split de teste, com os mesmos critérios do pipeline de produção.

- injetora: pede as categorias do `<cats>` e confere a saída com o auditor (analisar()), o
  mesmo que rotulou o dataset. `exato` = encontrou exatamente as pedidas, sem dúvida (é o que
  o auditar_desafio() aceita); `pedidas_presentes`/`extras` = o que faltou e o que sobrou;
  `marcacoes_batem` = as marcações ⟦...⟧ do modelo são as categorias que o auditor achou.
  Não executa o código (os exemplos exportados não levam os testes do problema).
- solucao: validar_solucao() de produção. `passa` = passa nos exemplos do contexto;
  `aprovado` = passa e analisar() == [] (código limpo).
- contexto: o contexto gerado tem exemplos executáveis, está em inglês, respeita o <formato>
  pedido, os asserts parseiam e chamam a assinatura, e o enunciado não é cópia do treino.
  Com --adaptador-solucao, a IA 2 resolve cada contexto válido: `resolvido` = a solução passa
  nos exemplos que a IA 1 inventou e é limpa (o começo do pipeline de produção, IA 1 → IA 2);
  `resolvido_consenso` = com --amostras-solucao soluções, as saídas dos exemplos são trocadas
  pelas da maioria (validar.exemplos_por_consenso) e alguma das que concordam é aprovada.

Dependências: as do treino (requirements-treino.txt) e, para o auditor, ruff e black.
ATENÇÃO: solucao e contexto EXECUTAM o código gerado (com os limites de executar(), que não são
um sandbox). Rode no Colab/Kaggle ou num container.

Uso:
    python avaliar.py --tarefa injetora --adaptador adaptadores/injetora/final
    python avaliar.py --tarefa solucao --adaptador adaptadores/solucao/final
    python avaliar.py --tarefa contexto --adaptador adaptadores/contexto/final \\
        --adaptador-solucao adaptadores/solucao/final
"""

from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from statistics import median

from common import (
    CATEGORIAS,
    analisar,
    categorias_de,
    configurar_console,
    duvidas,
    nao_ingles,
    parse_seguro,
    remover_marcacoes,
    separar_entrada,
)
from exportar import SISTEMA
from validar import APROVADO, exemplos_do_contexto, exemplos_por_consenso, validar_solucao

MODELO_PADRAO = "Qwen/Qwen2.5-Coder-1.5B-Instruct"
TAREFAS = ("contexto", "solucao", "injetora")
MAX_TOKENS_GERADOS = 1024
LOTE_PADRAO = 8
# Consenso dos exemplos (contexto de ponta a ponta): 1 solução gulosa + sorteadas.
AMOSTRAS_SOLUCAO = 4
TEMPERATURA_AMOSTRAS = 0.8
TOP_P_AMOSTRAS = 0.95
MARCA_ABRE = "⟦"  # sobrou depois de remover_marcacoes(): a marcação não estava no fim da linha, após 1 espaço
SECAO_ASSINATURA = "\nSignature:\n"
SECAO_EXEMPLOS = "\nExamples:\n"
TAGS_RE = re.compile(r"<(op|dif|formato|usa)>(\S*)")
NOME_ASSINATURA_RE = re.compile(r"(?:def|class)\s+(\w+)")
CERCA_RE = re.compile(r"\A```[a-z]*\n(.*?)\n?```\s*\Z", re.S)
PREFIXO_COPIA = 120  # caracteres do enunciado (normalizado) comparados com os do treino
# Motivos do validar_solucao() em que a solução já passou nos exemplos.
MOTIVOS_QUE_PASSAM = {"", "nao_limpo", "nao_parseia"}


# ---------------------------------------------------------------- injetora


def avaliar_injetora(entrada: str, gerado: str) -> dict:
    """Confere uma saída gerada contra as categorias pedidas na entrada."""
    pedidas, _ = separar_entrada(entrada)
    codigo, marcas = remover_marcacoes(gerado)
    achados = analisar(codigo)
    if achados is None:
        return {
            "pedidas": pedidas,
            "valido": False,
            "encontradas": [],
            "exato": False,
            "duvida": False,
            "pedidas_presentes": [],
            "extras": [],
            "marcacoes_batem": False,
            "marcacao_fora_do_formato": MARCA_ABRE in codigo,
        }
    encontradas = categorias_de(achados)
    return {
        "pedidas": pedidas,
        "valido": True,
        "encontradas": sorted(encontradas),
        "exato": encontradas == set(pedidas) and not duvidas(achados),
        "duvida": bool(duvidas(achados)),
        "pedidas_presentes": sorted(set(pedidas) & encontradas),
        "extras": sorted(encontradas - set(pedidas)),
        "marcacoes_batem": {m["categoria"] for m in marcas} == encontradas,
        "marcacao_fora_do_formato": MARCA_ABRE in codigo,
    }


def resumir_injetora(resultados: list[dict]) -> dict:
    """Taxas gerais e rendimento por categoria pedida."""
    pedidas = Counter(c for r in resultados for c in r["pedidas"])
    presentes = Counter(c for r in resultados for c in r["pedidas_presentes"])
    exatos = Counter(c for r in resultados if r["exato"] for c in r["pedidas"])
    extras = Counter(c for r in resultados for c in r["extras"])
    por_categoria = {
        c: {
            "pedida": pedidas[c],
            "presente": _fracao(presentes[c], pedidas[c]),
            "exato": _fracao(exatos[c], pedidas[c]),
            "extra_sem_pedir": extras[c],
        }
        for c in CATEGORIAS
    }
    return {
        "exemplos": len(resultados),
        "geral": _taxas(resultados, ("valido", "exato", "duvida", "marcacoes_batem", "marcacao_fora_do_formato")),
        "por_categoria": por_categoria,
    }


# ---------------------------------------------------------------- solução


def sem_cercas(texto: str) -> str:
    """Tira a cerca ```python ... ``` se o modelo a escreveu (o dataset não tem)."""
    m = CERCA_RE.match(texto.strip())
    return m.group(1) + "\n" if m else texto


def avaliar_solucao(contexto: str, gerado: str) -> dict:
    r = validar_solucao(contexto, sem_cercas(gerado))
    return {
        "formata": r.motivo != "nao_formata",
        "passa": r.motivo in MOTIVOS_QUE_PASSAM,
        "aprovado": r.status == APROVADO,
        "motivo": r.motivo,
        "categorias_sujas": sorted({g["categoria"] for g in r.gabarito}),
    }


def resumir_solucao(resultados: list[dict]) -> dict:
    return {
        "exemplos": len(resultados),
        "geral": _taxas(resultados, ("formata", "passa", "aprovado")),
        "por_fonte": _por(resultados, "fonte", ("passa", "aprovado")),
        "motivos": dict(Counter(r["motivo"] or "aprovado" for r in resultados).most_common()),
        "categorias_que_sujam": dict(Counter(c for r in resultados for c in r["categorias_sujas"]).most_common()),
    }


# ---------------------------------------------------------------- contexto


def tags_da_entrada(entrada: str) -> dict[str, str]:
    return dict(TAGS_RE.findall(entrada))


def enunciado(contexto: str) -> str:
    return contexto.split(SECAO_ASSINATURA, 1)[0].split(SECAO_EXEMPLOS, 1)[0]


def chave_de_copia(contexto: str) -> str:
    """Começo do enunciado normalizado: igual ao de um exemplo do treino = decorado."""
    return " ".join(enunciado(contexto).lower().split())[:PREFIXO_COPIA]


def _assinatura(contexto: str) -> str:
    return contexto.split(SECAO_ASSINATURA, 1)[1].split("\n", 1)[0] if SECAO_ASSINATURA in contexto else ""


def formato_do_contexto(contexto: str, exemplos: dict) -> str:
    """O <formato> que o contexto gerado realmente tem (o mesmo contrato do dataset 1)."""
    if exemplos.get("tipo") == "io":
        return "script"
    assinatura = _assinatura(contexto)
    if assinatura.startswith("class "):
        return "classe"
    return "funcao" if assinatura.startswith("def ") else "?"


def exemplos_consistentes(contexto: str, exemplos: dict) -> bool:
    """Asserts parseiam e usam o nome da assinatura; exemplos de I/O só precisam existir."""
    if exemplos.get("tipo") != "assert":
        return bool(exemplos)
    nome = NOME_ASSINATURA_RE.match(_assinatura(contexto))
    return all(parse_seguro(a) is not None and (nome is None or nome.group(1) in a) for a in exemplos["asserts"])


def avaliar_contexto(entrada: str, gerado: str, referencia: str, copias: set[str]) -> dict:
    exemplos = exemplos_do_contexto(gerado)
    pedido = tags_da_entrada(entrada).get("formato", "?")
    resultado = {
        "formato": pedido,
        "tem_exemplos": bool(exemplos),
        "ingles": not nao_ingles(gerado),
        "formato_bate": formato_do_contexto(gerado, exemplos) == pedido,
        "exemplos_consistentes": exemplos_consistentes(gerado, exemplos),
        "copiado_do_treino": chave_de_copia(gerado) in copias,
        "caracteres": len(gerado),
        "caracteres_referencia": len(referencia),
    }
    resultado["valido"] = all(resultado[c] for c in ("tem_exemplos", "ingles", "formato_bate", "exemplos_consistentes"))
    return resultado


def resumir_contexto(resultados: list[dict]) -> dict:
    colunas = ("valido", "tem_exemplos", "ingles", "formato_bate", "exemplos_consistentes", "copiado_do_treino")
    resolvidos = [r for r in resultados if "resolvido" in r]
    com_consenso = any("resolvido_consenso" in r for r in resultados)
    por_formato = ("valido", "formato_bate") + (("resolvido",) if resolvidos else ())
    por_formato += ("resolvido_consenso",) if com_consenso else ()
    resumo = {
        "exemplos": len(resultados),
        "geral": _taxas(resultados, colunas),
        "por_formato": _por(resultados, "formato", por_formato),
        "mediana_caracteres": {
            "gerado": _mediana(resultados, "caracteres"),
            "referencia": _mediana(resultados, "caracteres_referencia"),
        },
    }
    if resolvidos:
        resumo["geral"]["resolvido"] = _fracao(sum(r["resolvido"] for r in resolvidos), len(resultados))
    if com_consenso:
        resumo["geral"]["resolvido_consenso"] = _fracao(
            sum(r.get("resolvido_consenso", False) for r in resultados), len(resultados)
        )
        motivos = Counter(r["motivo_solucao"] or "aprovado" for r in resolvidos)
        resumo["motivos_da_solucao"] = dict(motivos.most_common())
    return resumo


# ---------------------------------------------------------------- relatório


def _fracao(parte: int, total: int) -> float | None:
    return parte / total if total else None


def _mediana(resultados: list[dict], campo: str) -> int:
    return round(median(r[campo] for r in resultados)) if resultados else 0


def _taxas(resultados: list[dict], chaves) -> dict:
    return {c: _fracao(sum(bool(r.get(c)) for r in resultados), len(resultados)) for c in chaves}


def _por(resultados: list[dict], campo: str, chaves) -> dict:
    grupos: dict[str, list[dict]] = {}
    for r in resultados:
        grupos.setdefault(str(r.get(campo, "?")), []).append(r)
    return {g: {"exemplos": len(rs), **_taxas(rs, chaves)} for g, rs in sorted(grupos.items())}


def _celula(valor) -> str:
    if valor is None:
        return "-"
    return f"{valor:.0%}" if isinstance(valor, float) else str(valor)


def imprimir(resumo: dict) -> None:
    print(f"\n=== {resumo['exemplos']} exemplos ===")
    print(" | ".join(f"{chave.replace('_', ' ')} {_celula(v)}" for chave, v in resumo["geral"].items()))
    for nome, valor in resumo.items():
        if nome.startswith("por_") and valor:
            colunas = list(next(iter(valor.values())))
            print(f"\n{nome.replace('_', ' '):<28}" + "".join(f"{c.replace('_', ' '):>17}" for c in colunas))
            for linha, celulas in valor.items():
                print(f"{linha:<28}" + "".join(f"{_celula(celulas[c]):>17}" for c in colunas))
        elif nome not in ("exemplos", "geral") and valor:
            print(f"\n{nome.replace('_', ' ')}: " + ", ".join(f"{k} {_celula(v)}" for k, v in valor.items()))


# ---------------------------------------------------------------- modelo


def carregar_modelo(base: str, adaptador: str):
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    from treinar import iniciar_embeddings, pedacos_dos_novos

    tokenizer = AutoTokenizer.from_pretrained(adaptador)
    tokenizer.padding_side = "left"  # geração em lote
    quantizacao = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16)
    try:
        modelo = AutoModelForCausalLM.from_pretrained(
            base, quantization_config=quantizacao, dtype=torch.float16, device_map="auto"
        )
    except TypeError:
        modelo = AutoModelForCausalLM.from_pretrained(
            base, quantization_config=quantizacao, torch_dtype=torch.float16, device_map="auto"
        )
    # Os embeddings dos tokens novos não estão no adaptador: sem isto, <cats> e ⟦...⟧ viram lixo.
    iniciar_embeddings(modelo, tokenizer, pedacos_dos_novos(AutoTokenizer.from_pretrained(base), tokenizer))
    return tokenizer, PeftModel.from_pretrained(modelo, adaptador, adapter_name="principal").eval()


def gerar(tokenizer, modelo, conversas: list[list[dict]], amostras: int = 1) -> list[str]:
    """Uma saída gulosa por conversa ou, com amostras > 1, `amostras` sorteadas por conversa (em sequência)."""
    import torch

    prompts = [tokenizer.apply_chat_template(c, tokenize=False, add_generation_prompt=True) for c in conversas]
    entrada = tokenizer(prompts, return_tensors="pt", padding=True).to(modelo.device)
    sorteio = (
        {"do_sample": False}
        if amostras == 1
        else {
            "do_sample": True,
            "temperature": TEMPERATURA_AMOSTRAS,
            "top_p": TOP_P_AMOSTRAS,
            "num_return_sequences": amostras,
        }
    )
    with torch.no_grad():
        saida = modelo.generate(
            **entrada, max_new_tokens=MAX_TOKENS_GERADOS, pad_token_id=tokenizer.pad_token_id, **sorteio
        )
    return tokenizer.batch_decode(saida[:, entrada["input_ids"].shape[1] :], skip_special_tokens=True)


def gerar_em_lotes(tokenizer, modelo, conversas: list[list[dict]], lote: int, rotulo: str):
    """Gera lote a lote, devolvendo (índice, texto) para gravar o progresso."""
    for inicio in range(0, len(conversas), lote):
        yield from enumerate(gerar(tokenizer, modelo, conversas[inicio : inicio + lote]), inicio)
        print(f"{min(inicio + lote, len(conversas))}/{len(conversas)} {rotulo}", flush=True)


# ---------------------------------------------------------------- CLI


def ler_chat(caminho: Path, maximo: int | None) -> list[dict]:
    linhas = caminho.read_text(encoding="utf-8").splitlines()
    return [json.loads(linha) for linha in linhas if linha.strip()][:maximo]


def avaliar_um(tarefa: str, registro: dict, gerado: str, copias: set[str]) -> dict:
    entrada, referencia = registro["messages"][1]["content"], registro["messages"][2]["content"]
    if tarefa == "injetora":
        resultado = avaliar_injetora(entrada, gerado)
    elif tarefa == "solucao":
        resultado = avaliar_solucao(entrada, gerado)
    else:
        resultado = avaliar_contexto(entrada, gerado, referencia, copias)
    return {**resultado, "fonte": registro.get("meta", {}).get("fonte", "?"), "gerado": gerado}


def resolver_contextos(args, tokenizer, modelo, resultados: list[dict]) -> None:
    """IA 2 resolve os contextos válidos da IA 1 (troca de adaptador no mesmo modelo base)."""
    modelo.load_adapter(args.adaptador_solucao, adapter_name="solucao")
    modelo.set_adapter("solucao")
    validos = [r for r in resultados if r["valido"]]
    conversas = [
        [{"role": "system", "content": SISTEMA["solucao"]}, {"role": "user", "content": r["gerado"]}] for r in validos
    ]
    for i, solucao in gerar_em_lotes(tokenizer, modelo, conversas, args.lote, "contextos resolvidos"):
        avaliacao = avaliar_solucao(validos[i]["gerado"], solucao)
        validos[i].update(resolvido=avaliacao["aprovado"], motivo_solucao=avaliacao["motivo"], solucao=solucao)
    extras = args.amostras_solucao - 1
    if extras > 0:
        lote = max(1, args.lote // extras)
        for inicio in range(0, len(conversas), lote):
            textos = gerar(tokenizer, modelo, conversas[inicio : inicio + lote], amostras=extras)
            for k, r in enumerate(validos[inicio : inicio + lote]):
                r["amostras"] = textos[k * extras : (k + 1) * extras]
            print(f"{min(inicio + lote, len(conversas))}/{len(conversas)} contextos com amostras", flush=True)
        for r in validos:
            r.update(resolver_por_consenso(r["gerado"], [r["solucao"], *r["amostras"]]))
    for r in resultados:
        r.setdefault("resolvido", False)
        r.setdefault("motivo_solucao", "contexto_invalido")
        if extras > 0:
            r.setdefault("resolvido_consenso", False)


def resolver_por_consenso(contexto: str, solucoes: list[str]) -> dict:
    """Corrige as saídas dos exemplos pelo consenso das soluções e vê se alguma das que
    concordam é aprovada no contexto corrigido (o que a produção faria)."""
    solucoes = [sem_cercas(s) for s in solucoes]
    consenso = exemplos_por_consenso(contexto, solucoes)
    if consenso is None:
        return {"resolvido_consenso": False, "concordancia": 0}
    corrigido, concordam = consenso
    aprovadas = [i for i in concordam if avaliar_solucao(corrigido, solucoes[i])["aprovado"]]
    return {
        "resolvido_consenso": bool(aprovadas),
        "concordancia": len(concordam),
        "exemplos_corrigidos": corrigido != contexto,
        "contexto_corrigido": corrigido,
    }


RESUMIR = {"injetora": resumir_injetora, "solucao": resumir_solucao, "contexto": resumir_contexto}


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tarefa", choices=TAREFAS, default="injetora")
    ap.add_argument("--adaptador", required=True, help="pasta salva pelo treinar.py (…/<tarefa>/final)")
    ap.add_argument("--adaptador-solucao", help="só contexto: a IA 2 resolve os contextos gerados")
    ap.add_argument(
        "--amostras-solucao",
        type=int,
        default=AMOSTRAS_SOLUCAO,
        help="só contexto: soluções por contexto para o consenso dos exemplos (1 desliga)",
    )
    ap.add_argument("--modelo", default=MODELO_PADRAO, help="o mesmo modelo base do treino")
    ap.add_argument("--dados", default=None, help="padrão: saida/treino/<tarefa>.test.jsonl")
    ap.add_argument("--max-exemplos", type=int, default=None)
    ap.add_argument("--lote", type=int, default=LOTE_PADRAO)
    ap.add_argument("--saida", default=None, help="resultado de cada exemplo (padrão: avaliacao_<tarefa>.jsonl)")
    args = ap.parse_args()

    dados = Path(args.dados or f"saida/treino/{args.tarefa}.test.jsonl")
    saida = Path(args.saida or f"avaliacao_{args.tarefa}.jsonl")
    registros = ler_chat(dados, args.max_exemplos)
    treino = dados.with_name(dados.name.replace(".test.", ".train."))
    copias = (
        {chave_de_copia(r["messages"][2]["content"]) for r in ler_chat(treino, None)}
        if args.tarefa == "contexto" and treino.exists()
        else set()
    )
    tokenizer, modelo = carregar_modelo(args.modelo, args.adaptador)
    conversas = [r["messages"][:2] for r in registros]
    resultados = [
        avaliar_um(args.tarefa, registros[i], gerado, copias)
        for i, gerado in gerar_em_lotes(tokenizer, modelo, conversas, args.lote, "exemplos avaliados")
    ]
    if args.tarefa == "contexto" and args.adaptador_solucao:
        resolver_contextos(args, tokenizer, modelo, resultados)
    with saida.open("w", encoding="utf-8") as arquivo:
        arquivo.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in resultados)
    resumo = RESUMIR[args.tarefa](resultados)
    imprimir(resumo)
    saida.with_suffix(".resumo.json").write_text(json.dumps(resumo, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
