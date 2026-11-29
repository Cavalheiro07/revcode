"""Treina um adaptador LoRA (QLoRA 4-bit) para uma das 3 IAs, a partir de saida/treino/ (exportar.py).

Configurado para GPU pequena (GTX 1660 Super, 6 GB, sem bf16): pesos em 4-bit, fp16,
batch 1 com acumulação de gradiente, gradient checkpointing e sequência de 1024 tokens
(99,9% dos exemplos cabem inteiros).

- Por padrão, as marcações (⟦categoria⟧) e as tags (<cats>, <op>...) são texto comum: o
  modelo as soletra com os pedaços que já conhece. Com --tokens-novos (o formato antigo,
  que falhou no piloto de 26/09/2026: o modelo emitia o `⟦` do vocabulário base no lugar
  da marcação inteira), elas entram no tokenizer como tokens
  normais (não "special": o decode não pode apagá-los). O embedding de cada um é a
  média dos pedaços em que o tokenizer original o quebrava, e fica fixo: o LoRA aprende
  a usá-lo. Ele NÃO vai para o adaptador salvo: quem carrega o adaptador refaz a média
  (pedacos_dos_novos() + iniciar_embeddings(), como o avaliar.py). Treinar essas linhas
  com o `trainable_token_indices` do PEFT quebra a perda do TRL em modelos com pesos
  amarrados, como o Qwen (testado no Colab em 25/09/2026).
- Os parâmetros treináveis (o LoRA) ficam em float32; o resto do modelo em 4-bit/fp16.
  O Qwen declara bfloat16 na config, e o fp16 da T4/1660 não ajusta gradientes em bf16.
- A perda só conta a resposta (completion_only_loss): o modelo não aprende a repetir
  a instrução nem a entrada.
- Checkpoints a cada --passos-checkpoint passos; --retomar continua de onde parou
  (útil no Colab, que derruba a sessão).

Dependências só do treino: requirements-treino.txt (instale o torch com CUDA antes).

Uso:
    python exportar.py
    python treinar.py --tarefa injetora --modelo Qwen/Qwen2.5-Coder-0.5B-Instruct --max-exemplos 200  # teste rápido
    python treinar.py --tarefa injetora                         # 1,5B, 2 épocas
    python treinar.py --tarefa injetora --retomar               # continua do último checkpoint
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

from common import configurar_console
from exportar import ARQUIVO_TOKENS

MODELO_PADRAO = "Qwen/Qwen2.5-Coder-1.5B-Instruct"
TAREFAS = ("contexto", "solucao", "injetora")
EPOCAS_PADRAO = {"contexto": 2, "solucao": 1, "injetora": 2}  # pilotos: a validação piora depois disso
FRACAO_AQUECIMENTO = 0.03  # passos de warmup, em fração do total
# Sem estes o treino não é o planejado: se a versão do trl não os aceitar, é melhor parar.
PARAMETROS_ESSENCIAIS = {
    "completion_only_loss",
    "max_length",
    "fp16",
    "gradient_checkpointing",
    "eval_strategy",
    "save_strategy",
    "gradient_accumulation_steps",
}


def carregar(pasta: Path, tarefa: str, split: str, max_exemplos: int | None):
    """Dataset no formato prompt/completion conversacional (a perda conta só a completion)."""
    from datasets import Dataset

    linhas = (pasta / f"{tarefa}.{split}.jsonl").read_text(encoding="utf-8").splitlines()
    registros = [json.loads(linha)["messages"] for linha in linhas if linha.strip()][:max_exemplos]
    return Dataset.from_list([{"prompt": m[:-1], "completion": m[-1:]} for m in registros])


def preparar_tokenizer(modelo: str, tokens: list[str]):
    """(tokenizer com os tokens novos, pedaços de cada token novo no tokenizer original)."""
    from transformers import AutoTokenizer

    tokenizer = AutoTokenizer.from_pretrained(modelo)
    pedacos = {t: tokenizer.encode(t, add_special_tokens=False) for t in tokens}
    tokenizer.add_tokens(tokens)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    return tokenizer, pedacos


def pedacos_dos_novos(original, tokenizer) -> dict[str, list[int]]:
    """Pedaços (no tokenizer original) de cada token que o treino acrescentou ao `tokenizer`.

    Os embeddings dos tokens novos não são salvos no adaptador (o vocabulário do Qwen já tem
    linhas sobrando, então o PEFT não vê redimensionamento): quem carrega o adaptador tem que
    refazer iniciar_embeddings(), que é determinístico, com estes pedaços.
    """
    conhecidos = original.get_vocab()
    return {t: original.encode(t, add_special_tokens=False) for t in tokenizer.get_added_vocab() if t not in conhecidos}


def carregar_modelo(modelo: str):
    import torch
    from transformers import AutoModelForCausalLM, BitsAndBytesConfig

    quantizacao = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.float16,
        bnb_4bit_use_double_quant=True,
    )
    try:  # transformers >= 4.56 usa `dtype`; o `torch_dtype` antigo passou a ser ignorado
        return AutoModelForCausalLM.from_pretrained(
            modelo, quantization_config=quantizacao, dtype=torch.float16, device_map="auto"
        )
    except TypeError:
        return AutoModelForCausalLM.from_pretrained(
            modelo, quantization_config=quantizacao, torch_dtype=torch.float16, device_map="auto"
        )


def iniciar_embeddings(modelo, tokenizer, pedacos: dict[str, list[int]]) -> list[int]:
    """Embedding de cada token novo = média dos pedaços antigos. Devolve os ids novos."""
    import torch

    if len(tokenizer) > modelo.get_input_embeddings().weight.shape[0]:
        modelo.resize_token_embeddings(len(tokenizer))
    entrada, saida = modelo.get_input_embeddings().weight, modelo.get_output_embeddings().weight
    ids = []
    with torch.no_grad():
        for token, partes in pedacos.items():
            novo = tokenizer.convert_tokens_to_ids(token)
            entrada[novo] = entrada[partes].mean(dim=0)
            if saida.data_ptr() != entrada.data_ptr():  # modelos sem pesos amarrados (ex.: 7B)
                saida[novo] = saida[partes].mean(dim=0)
            ids.append(novo)
    return ids


def config_lora(args):
    from peft import LoraConfig

    return LoraConfig(
        r=args.rank, lora_alpha=2 * args.rank, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"
    )


def treinaveis_em_float32(modelo) -> None:
    """LoRA em float32: o GradScaler do fp16 não ajusta gradientes em bf16/fp16."""
    for parametro in modelo.parameters():
        if parametro.requires_grad:
            parametro.data = parametro.data.float()


def config_treino(args, saida: Path, n_treino: int):
    """SFTConfig com só os parâmetros que a versão instalada do trl conhece.

    O trl/transformers renomeia e remove parâmetros com frequência (ex.: `warmup_ratio`):
    os desconhecidos são avisados e ignorados, menos os essenciais, que param o treino.
    """
    import dataclasses

    from trl import SFTConfig

    epocas = args.epocas or EPOCAS_PADRAO[args.tarefa]
    passos = math.ceil(n_treino / args.acumulacao * epocas)
    parametros = dict(
        output_dir=str(saida),
        num_train_epochs=epocas,
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=args.acumulacao,
        learning_rate=args.lr,
        lr_scheduler_type="cosine",
        warmup_steps=max(1, round(FRACAO_AQUECIMENTO * passos)),
        optim="paged_adamw_8bit",
        fp16=True,
        bf16=False,
        gradient_checkpointing=True,
        max_length=args.max_tokens,
        completion_only_loss=True,
        eval_strategy="steps",
        eval_steps=args.passos_checkpoint,
        save_strategy="steps",
        save_steps=args.passos_checkpoint,
        save_total_limit=2,
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        logging_steps=10,
        report_to="none",
    )
    aceitos = {campo.name for campo in dataclasses.fields(SFTConfig)}
    faltam = set(parametros) - aceitos
    if faltam & PARAMETROS_ESSENCIAIS:
        raise SystemExit(f"esta versão do trl não aceita {sorted(faltam & PARAMETROS_ESSENCIAIS)}")
    if faltam:
        print(f"aviso: esta versão do trl não aceita {sorted(faltam)}; seguindo sem eles")
    return SFTConfig(**{nome: valor for nome, valor in parametros.items() if nome in aceitos})


def treinar(args) -> Path:
    from peft import prepare_model_for_kbit_training
    from trl import SFTTrainer

    pasta, saida = Path(args.dados), Path(args.saida) / args.tarefa
    tokens = json.loads((pasta / ARQUIVO_TOKENS).read_text(encoding="utf-8")) if args.tokens_novos else []
    tokenizer, pedacos = preparar_tokenizer(args.modelo, tokens)
    modelo = carregar_modelo(args.modelo)
    iniciar_embeddings(modelo, tokenizer, pedacos)
    modelo = prepare_model_for_kbit_training(modelo, use_gradient_checkpointing=True)
    treino = carregar(pasta, args.tarefa, "train", args.max_exemplos)
    treinador = SFTTrainer(
        model=modelo,
        args=config_treino(args, saida, len(treino)),
        processing_class=tokenizer,
        peft_config=config_lora(args),
        train_dataset=treino,
        eval_dataset=carregar(pasta, args.tarefa, "val", args.max_exemplos),
    )
    treinaveis_em_float32(treinador.model)
    treinador.train(resume_from_checkpoint=args.retomar or None)
    treinador.save_model(str(saida / "final"))
    tokenizer.save_pretrained(str(saida / "final"))
    return saida / "final"


def main():
    configurar_console()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tarefa", choices=TAREFAS, required=True)
    ap.add_argument("--modelo", default=MODELO_PADRAO)
    ap.add_argument("--dados", default="saida/treino", help="pasta gerada pelo exportar.py")
    ap.add_argument("--saida", default="adaptadores")
    ap.add_argument("--epocas", type=float, default=None, help="padrão: 2 (no piloto, a 3ª época decorou)")
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--acumulacao", type=int, default=16, help="batch efetivo (batch por passo é 1)")
    ap.add_argument("--max-tokens", type=int, default=1024)
    ap.add_argument("--passos-checkpoint", type=int, default=50)
    ap.add_argument("--max-exemplos", type=int, default=None, help="para um teste rápido")
    ap.add_argument("--retomar", action="store_true", help="continua do último checkpoint em --saida")
    ap.add_argument(
        "--tokens-novos",
        action="store_true",
        help="marcações e tags como tokens novos (desligado: falhou no piloto, ver CLAUDE.md)",
    )
    args = ap.parse_args()
    print(f"adaptador salvo em {treinar(args)}")


if __name__ == "__main__":
    main()
