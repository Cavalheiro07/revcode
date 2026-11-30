# ADR-0008: Nova tentativa, tempo limite e camada anticorrupção na integração com as IAs

- **Status:** substituído pelo [ADR-0011](0011-tempo-limite-sem-nova-tentativa.md)
- **Data:** 2026-11-28
- **PR que implementou:** [#29](https://github.com/Cavalheiro07/revcode/pull/29), [#46](https://github.com/Cavalheiro07/revcode/pull/46), [#60](https://github.com/Cavalheiro07/revcode/pull/60) e [#35](https://github.com/Cavalheiro07/revcode/pull/35)

## Contexto

O serviço das IAs (ver o [ADR-0001](0001-monolito-modular-e-servico-de-ia.md)) roda em CPU, reinicia ao trocar de
modelo e pode ficar sem memória: falhas de segundos são normais. Ele também fala outra língua: campos em português
(`codigo_exibido`, `gabarito`, `linha`), categorias como texto e vários itens de gabarito na mesma linha. Uma falha
passageira não deveria virar erro para o admin, e o formato do serviço não deveria se espalhar pelo backend.

## Decisão

- Toda chamada ao serviço passa pelo `IaClient`, com **tempo limite** (`IA_TIMEOUT_MS`) e **nova tentativa** nas
  leituras (GET): duas vezes, depois de 200 e 600 ms, quando a rede falha ou o serviço responde 502, 503 ou 504.
  Escritas não repetem (gerar duas vezes custaria minutos de CPU). Esgotadas as tentativas, o admin recebe um 503 com
  a instrução de como subir o serviço.
- Uma **camada anticorrupção** (`lib/ia.ts` e `lib/ia-conversao.ts`) traduz os erros e os desafios do serviço para o
  modelo do jogo; nenhum outro arquivo conhece os tipos do serviço.

## Alternativas consideradas

| Alternativa | Por que foi descartada |
|---|---|
| Circuit breaker | Só o admin usa o serviço, poucas vezes por dia: não há volume que justifique |
| Repetir também os POST | Gerar é caro e não é idempotente |
| Usar os tipos do serviço direto nas rotas | Espalha `codigo_exibido` e as regras do serviço pelo backend |
| Mudar o serviço para falar o formato do backend | O mesmo serviço atende o gerador offline e o modo de teste, que já usam esse formato |

## Consequências

**Positivas**

- Uma queda de segundos (o serviço reiniciando) não chega ao admin.
- Uma mudança no formato do serviço muda só `lib/ia.ts` e `lib/ia-conversao.ts`.

**Negativas**

- Com o serviço fora do ar de verdade, cada leitura leva ~0,8 s a mais para falhar.
- A tradução duplica tipos (`DesafioIa` e `ChallengeFromIa`) que precisam andar juntos com o serviço.
