import type { Config } from '../config.js';
import { AppError } from './errors.js';

// Cliente do serviço das IAs (api.py, repositório revcode_datasets; contrato em API.md e openapi.json de lá).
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
  'O serviço das IAs está fora do ar. Suba o api.py do revcode_datasets (python api.py --mock ou python subir.py).';

export function createIaClient(config: Config): IaClient {
  const base = config.IA_URL.replace(/\/$/, '');

  async function call<T>(path: string, init: { method?: string; body?: unknown; admin?: boolean } = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.admin) headers['X-Admin-Token'] = config.IA_ADMIN_TOKEN;
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method: init.method ?? 'GET',
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(config.IA_TIMEOUT_MS),
      });
    } catch {
      throw new AppError(503, 'IA_UNAVAILABLE', FORA_DO_AR);
    }
    const data = (await res.json().catch(() => null)) as (T & { erro?: string }) | null;
    if (!res.ok) {
      const message = data?.erro ?? `O serviço das IAs respondeu ${res.status}.`;
      // 401/403 do serviço das IAs é configuração errada daqui (IA_ADMIN_TOKEN), não falta de permissão do admin.
      const status = res.status === 401 || res.status === 403 ? 502 : res.status;
      throw new AppError(status, res.status === 401 || res.status === 403 ? 'IA_TOKEN_INVALID' : 'IA_ERROR', message);
    }
    return data as T;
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
