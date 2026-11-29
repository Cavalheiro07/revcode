import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { AppError } from '../src/lib/errors.js';
import { createIaClient } from '../src/lib/ia.js';

// O cliente fala HTTP com o serviço das IAs (api.py): aqui, com um servidor falso de verdade.
let pedidos: { method: string; url: string; token?: string; body: string }[] = [];
let server: Server;
let url = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      pedidos.push({ method: req.method!, url: req.url!, token: req.headers['x-admin-token'] as string, body });
      res.writeHead(req.url === '/v1/admin/fila' && req.headers['x-admin-token'] !== 'certo' ? 401 : 200, {
        'Content-Type': 'application/json',
      });
      res.end(
        req.url === '/v1/admin/fila'
          ? req.headers['x-admin-token'] === 'certo'
            ? '[]'
            : '{"erro": "token inválido"}'
          : '{"ok": true, "modo": "mock"}',
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  pedidos = [];
});

const client = (overrides: Record<string, string> = {}) =>
  createIaClient(
    loadConfig({
      DATABASE_URL: 'postgresql://x:y@localhost:5432/z',
      JWT_SECRET: 'segredo-de-teste-com-mais-de-16',
      IA_URL: url,
      ...overrides,
    }),
  );

describe('cliente do serviço das IAs', () => {
  it('manda o token de administração só nas rotas de admin', async () => {
    const ia = client({ IA_ADMIN_TOKEN: 'certo' });
    await ia.saude();
    await ia.fila();
    expect(pedidos.map((p) => [p.url, p.token])).toEqual([
      ['/v1/saude', undefined],
      ['/v1/admin/fila', 'certo'],
    ]);
  });

  it('manda o pedido de geração e a rejeição no formato do serviço', async () => {
    const ia = client({ IA_ADMIN_TOKEN: 'certo' });
    await ia.gerar(3);
    await ia.rejeitar('abc', 'Ana', 'enunciado incoerente');
    expect(pedidos.map((p) => [p.method, p.url, JSON.parse(p.body)])).toEqual([
      ['POST', '/v1/admin/gerar', { quantidade: 3 }],
      ['POST', '/v1/admin/desafios/abc/rejeitar', { revisor: 'Ana', motivo: 'enunciado incoerente' }],
    ]);
  });

  it('token errado vira 502 de configuração, com a mensagem do serviço', async () => {
    const erro = await client({ IA_ADMIN_TOKEN: 'errado' })
      .fila()
      .catch((e) => e);
    expect(erro).toBeInstanceOf(AppError);
    expect(erro).toMatchObject({ statusCode: 502, code: 'IA_TOKEN_INVALID', message: 'token inválido' });
  });

  it('serviço fora do ar vira 503', async () => {
    const erro = await client({ IA_URL: 'http://127.0.0.1:9/v1', IA_TIMEOUT_MS: '1000' })
      .saude()
      .catch((e) => e);
    expect(erro).toMatchObject({ statusCode: 503, code: 'IA_UNAVAILABLE' });
  });
});
