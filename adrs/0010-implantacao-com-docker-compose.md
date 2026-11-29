# ADR-0010: Implantação com Docker Compose numa máquina

- **Status:** aceito
- **Data:** 2026-11-27
- **PR que implementou:** [#42](https://github.com/Cavalheiro07/revcode/pull/42) e [#47](https://github.com/Cavalheiro07/revcode/pull/47)

## Contexto

O sistema tem cinco processos (frontend, backend, serviço das IAs, PostgreSQL e MongoDB) e precisa rodar na máquina
de qualquer integrante e na do professor. Não há orçamento para nuvem, e o serviço das IAs precisa de ~6 GB de RAM e
dos modelos (~5 GB) num volume.

## Decisão

Cada parte tem a própria imagem Docker, e um único `docker-compose.local.yml` na raiz sobe tudo: os dois bancos, as
migrações e o seed, a API, o frontend e o serviço das IAs, com volumes para os dados e os modelos. Os contêineres
declaram verificação de saúde e a ordem de subida espera por ela. Para máquinas com pouca memória, `IA_MODO=teste`
sobe o serviço das IAs sem os modelos.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Nuvem (AWS ou similar) | Custo, e o professor precisa conseguir rodar sem conta |
| Kubernetes | Orquestração para cinco contêineres numa máquina só: complexidade sem ganho |
| Instalar cada parte à mão | Node, Python, llama.cpp e dois bancos com versões certas: cada máquina daria um problema diferente |

## Consequências

**Positivas**

- `docker compose -f docker-compose.local.yml up --build` sobe o sistema inteiro, igual em qualquer máquina.
- Os volumes guardam os bancos e os modelos entre uma subida e outra.

**Negativas**

- Sem alta disponibilidade nem escala: é uma máquina só.
- A primeira subida baixa ~5 GB de modelos e compila as imagens.
