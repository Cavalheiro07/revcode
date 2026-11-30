# 7. Padrão transversal: resiliência na integração com o serviço das IAs

O padrão aplicado é **resiliência** (livro, seção 18.4): **tempo limite** e **nova tentativa** nas chamadas ao
serviço das IAs, com **health check** (seção 18.5) nos dois lados. Como complemento, a integração tem uma **camada
anticorrupção** (seção 19.3). A decisão está no [ADR-0008](../adrs/0008-camada-anticorrupcao-e-resiliencia.md).

## Por que este sistema precisa

O serviço das IAs roda três modelos em CPU, reinicia ao trocar de modelo e pode ficar sem memória: cair por alguns
segundos é normal. Antes ([#29](https://github.com/Cavalheiro07/revcode/pull/29)), qualquer queda virava erro na tela do admin.

## Onde está no código

**Tempo limite** em toda chamada:

```ts
        signal: AbortSignal.timeout(config.IA_TIMEOUT_MS),
```

[`ia.ts#L104`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/ia.ts#L104)

**Nova tentativa** ([#35](https://github.com/Cavalheiro07/revcode/pull/35)): só nas leituras, só nas falhas passageiras, com espera crescente:

```ts
export const RETRY_DELAYS_MS = [200, 600];
/** Respostas que indicam que o serviço está momentaneamente indisponível e vale tentar de novo. */
const TRANSIENT_STATUS = new Set([502, 503, 504]);
```

[`ia.ts#L69-L71`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/ia.ts#L69-L71)

```ts
  async function call<T>(path: string, init: CallInit = {}): Promise<T> {
    const delays = (init.method ?? 'GET') === 'GET' ? RETRY_DELAYS_MS : [];
    for (let i = 0; ; i++) {
      try {
        return await attempt<T>(path, init);
      } catch (err) {
        if (!(err instanceof TransientFailure)) throw err;
        if (i >= delays.length) throw new AppError(503, 'IA_UNAVAILABLE', FORA_DO_AR);
        await sleep(delays[i]);
      }
    }
  }
```

[`ia.ts#L115-L126`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/ia.ts#L115-L126)

```mermaid
sequenceDiagram
    participant B as admin-ia.ts
    participant K as IaClient.call
    participant IA as Serviço das IAs
    B->>K: fila()
    K->>IA: GET /admin/fila
    IA-->>K: 503 (reiniciando)
    Note over K: espera 200 ms
    K->>IA: GET /admin/fila
    IA-->>K: 200
    K-->>B: desafios
```

POST não repete: pedir a geração duas vezes ocuparia a CPU por minutos. Os testes simulam um serviço que falha e
depois responde, um que nunca responde e um POST que não pode repetir:
[`ia.test.ts#L87`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/test/ia.test.ts#L87).

**Health check:** a API informa se ela e o banco estão de pé, e o contêiner das IAs declara a própria verificação, que
o Docker Compose usa para ordenar a subida:

```ts
  app.get('/health', { schema: { tags: ['health'], summary: 'Status da API e do banco' } }, async (_req, reply) => {
    try {
      await app.deps.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'degraded', database: 'down' });
    }
  });
```

[`health.ts#L4-L11`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/modules/health.ts#L4-L11)

```dockerfile
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=40 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/v1/saude', timeout=4)" || exit 1
```

[`Dockerfile#L23-L24`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/ia/Dockerfile#L23-L24)

## Complemento: camada anticorrupção

O serviço das IAs tem o modelo de dados dele (campos em português, categorias como texto, vários itens na mesma
linha). Só dois arquivos o conhecem: `lib/ia.ts` traduz os erros (401/403 de lá viram `IA_TOKEN_INVALID` daqui) e
`lib/ia-conversao.ts` traduz os desafios para o modelo do jogo:

```ts
function toAppError(status: number, data: { erro?: string } | null) {
  const message = data?.erro ?? `O serviço das IAs respondeu ${status}.`;
  if (status === 401 || status === 403) return new AppError(502, 'IA_TOKEN_INVALID', message);
  return new AppError(status, 'IA_ERROR', message);
}
```

[`ia.ts#L80-L84`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/ia.ts#L80-L84)

A conversão é [`ia-conversao.ts#L190`](https://github.com/Cavalheiro07/revcode/blob/e3c6c1d6aaae47360ae47470728b521a3d293958/backend/src/lib/ia-conversao.ts#L190); o módulo `admin-ia.ts` só vê
`IaClient` e o resultado da conversão.
