import type { Config } from '../config.js';
import { AppError } from './errors.js';

// Cliente do serviço das IAs (ia/api.py).
// O backend só usa a parte de geração: a fila de desafios gerados e auditados. Revisão, publicação, calendário e
// correção continuam aqui, no banco do RevCode.

/** Um item do gabarito como o serviço das IAs devolve: pode haver mais de um por linha. */
export interface ItemGabaritoIa {
  linha: number;
  categoria: string;
  grupo: number | null;
  regra: string;
  explicacao: string;
}

/** Desafio gerado (rota /admin/fila do serviço das IAs). */
export interface DesafioIa {
  id: string;
  status: 'aprovado' | 'revisao_obrigatoria' | string;
  contexto: string;
  codigo_limpo: string;
  codigo_exibido: string;
  categorias: string[];
  gabarito: ItemGabaritoIa[];
  sugestoes?: { linha: number; categoria: string; explicacao?: string }[];
  meta?: { tags?: string; pedidas?: string[]; atencao?: string; criado_em?: string };
}

export interface AndamentoIa {
  rodando: boolean;
  pedidos?: number;
  gerados?: number;
  tentativas?: number;
  descartes?: Record<string, number>;
  erro?: string;
}

export interface SaudeIa {
  ok: boolean;
  modo: string;
  modelos?: Record<string, string>;
}

export interface RevisaoIa {
  id: string;
  aprovado: boolean;
  revisor: string;
  em: string;
  motivo: string;
}

export interface IaClient {
  saude(): Promise<SaudeIa>;
  andamento(): Promise<AndamentoIa>;
  gerar(quantidade: number): Promise<AndamentoIa>;
  fila(): Promise<DesafioIa[]>;
  /** Tira o desafio da fila do gerador, registrando quem rejeitou e por quê. */
  rejeitar(id: string, revisor: string, motivo: string): Promise<RevisaoIa>;
}

const FORA_DO_AR =
  'O serviço das IAs está fora do ar. Suba o contêiner: docker compose -f docker-compose.local.yml up -d ia.';

/**
 * Esperas antes de cada nova tentativa (ms). Só as leituras (GET) tentam de novo: repetir um POST poderia gerar
 * desafios duas vezes. Uma falha passageira (o serviço reiniciando, a rede piscando) não chega ao admin.
 */
export const RETRY_DELAYS_MS = [200, 600];
/** Respostas que indicam que o serviço está momentaneamente indisponível e vale tentar de novo. */
const TRANSIENT_STATUS = new Set([502, 503, 504]);

type CallInit = { method?: string; body?: unknown; admin?: boolean };

class TransientFailure extends Error {}

/** Estourou o tempo limite: o serviço está travado, e repetir só multiplicaria a espera do admin. */
const isTimeout = (err: unknown) => err instanceof Error && err.name === 'TimeoutError';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** O erro do serviço das IAs traduzido para o backend: 401/403 de lá é token errado daqui (IA_ADMIN_TOKEN). */
function toAppError(status: number, data: { erro?: string } | null) {
  const message = data?.erro ?? `O serviço das IAs respondeu ${status}.`;
  if (status === 401 || status === 403) return new AppError(502, 'IA_TOKEN_INVALID', message);
  return new AppError(status, 'IA_ERROR', message);
}

export function createIaClient(config: Config): IaClient {
  const base = config.IA_URL.replace(/\/$/, '');

  function headersFor(init: CallInit) {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.admin) headers['X-Admin-Token'] = config.IA_ADMIN_TOKEN;
    return headers;
  }

  /** Uma tentativa: rede ou status passageiro viram TransientFailure; tempo limite e o resto, AppError. */
  async function attempt<T>(path: string, init: CallInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method: init.method ?? 'GET',
        headers: headersFor(init),
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(config.IA_TIMEOUT_MS),
      });
    } catch (err) {
      if (isTimeout(err)) throw new AppError(503, 'IA_UNAVAILABLE', FORA_DO_AR);
      throw new TransientFailure();
    }
    const data = (await res.json().catch(() => null)) as (T & { erro?: string }) | null;
    if (TRANSIENT_STATUS.has(res.status)) throw new TransientFailure();
    if (!res.ok) throw toAppError(res.status, data);
    return data as T;
  }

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

  return {
    saude: () => call<SaudeIa>('/saude'),
    andamento: () => call<AndamentoIa>('/admin/gerar', { admin: true }),
    gerar: (quantidade) => call<AndamentoIa>('/admin/gerar', { method: 'POST', body: { quantidade }, admin: true }),
    fila: () => call<DesafioIa[]>('/admin/fila', { admin: true }),
    rejeitar: (id, revisor, motivo) =>
      call<RevisaoIa>(`/admin/desafios/${encodeURIComponent(id)}/rejeitar`, {
        method: 'POST',
        body: { revisor, motivo },
        admin: true,
      }),
  };
}
