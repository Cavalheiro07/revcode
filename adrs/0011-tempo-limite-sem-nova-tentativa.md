# ADR-0011: Tempo limite estourado não gera nova tentativa na integração com as IAs

- **Status:** aceito; substitui o [ADR-0008](0008-camada-anticorrupcao-e-resiliencia.md)
- **Data:** 2026-11-30
- **PR que implementou:** [#77](https://github.com/Cavalheiro07/revcode/pull/77) e [#73](https://github.com/Cavalheiro07/revcode/pull/73)

## Contexto

O ADR-0008 previa que uma leitura com o serviço das IAs fora do ar levaria ~0,8 s a mais para falhar. Medido em
30/11/2026 com Docker Compose no Windows, isso não se confirmou: com o contêiner travado (`docker pause`), a fila levou
**30,8 s** (três tempos limite de 10 s mais as esperas); com ele parado, **12,6 s**. Além disso, a
tradução da fila tinha ficado no `admin-ia.ts`, fora da camada anticorrupção.

## Decisão

- Continuam valendo o **tempo limite** em toda chamada e a **nova tentativa** nas leituras (GET), depois de 200 e
  600 ms, quando a rede falha ou o serviço responde 502, 503 ou 504. Escritas não repetem.
- **Tempo limite estourado não repete**: o admin recebe o 503 na primeira vez. Um serviço que não respondeu em 10 s
  está travado ou ocupado, e insistir só multiplica a espera.
- Só `lib/ia.ts` e `lib/ia-conversao.ts` conhecem os campos do serviço, inclusive os da fila de revisão.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Manter o ADR-0008 | 30,8 s de espera na tela do admin |
| Reduzir `IA_TIMEOUT_MS` para todas as chamadas | Cortaria respostas legítimas com a CPU ocupada gerando |
| Circuit breaker | Só o admin usa o serviço, poucas vezes por dia: não há volume que justifique |

## Consequências

**Positivas**

- Com o serviço travado, a espera é de um tempo limite (10 s), não três.
- Uma mudança no formato do serviço muda só os dois arquivos da camada.

**Negativas**

- Uma lentidão passageira maior que o tempo limite vira erro para o admin, que precisa pedir de novo.
- Com o contêiner parado, a espera continua alta: cada tentativa ainda depende de a rede acusar a falha.
