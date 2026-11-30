import type { Category, ChallengeFormat } from '@prisma/client';
import type { DesafioIa, ItemGabaritoIa } from './ia.js';
import { lineCount } from './schemas.js';

// Converte um desafio do serviço das IAs para o formato do banco do RevCode.
//
// O gabarito daqui tem um problema por linha (ChallengeAnswer é único por desafio e linha) e de 3 a 6 itens.
// O do serviço das IAs pode ter vários itens na mesma linha (o mesmo except dispara E722 e S110) e marca toda
// linha de um bloco duplicado. Itens da mesma linha e categoria viram um só; uma linha com duas categorias, ou
// mais de 6 linhas, não cabe no jogo: escolher uma deixaria a outra fora do gabarito e puniria quem a marcasse.

export const SOURCE_IA = 'revcode-ia';
const MIN_LINES = 3;
const MAX_LINES = 6;
const MAX_TITLE = 160;
const MAX_CONTEXT = 2000;
const MAX_FILE_NAME = 80;
const MAX_RULE = 120;
const MAX_EXPLANATION = 1000;
const MAX_DIFFICULTY = 5;

const CATEGORIES = new Set<string>([
  'nome_generico',
  'comentario_ruim',
  'codigo_morto',
  'condicional_confusa',
  'magic_values',
  'retorno_inconsistente',
  'efeito_colateral',
  'erro_vago',
  'duplicacao',
  'multiplas_responsabilidades',
]);
const FORMATS: Record<string, ChallengeFormat> = { funcao: 'FUNCAO', script: 'SCRIPT', classe: 'CLASSE' };

export interface ChallengeFromIa {
  title: string;
  context: string;
  format: ChallengeFormat;
  difficulty: number;
  fileName: string;
  code: string;
  cleanCode: string;
  origin: 'IA';
  source: string;
  sourceId: string;
  answers: { line: number; category: Category; rule: string; explanation: string }[];
}

export type Conversion = { ok: true; challenge: ChallengeFromIa } | { ok: false; reason: string };

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const unique = (items: string[]) => [...new Set(items)];

/** O enunciado: o contexto da IA 1 sem as seções de assinatura e exemplos. */
export function statementOf(contexto: string) {
  return contexto.split(/\n\s*\n(?:Signature|Examples):/)[0].trim();
}

// Cabeçalhos dos enunciados (CodeNet: "Problem Statement") e a instrução genérica do modo de teste não dizem
// nada sobre o desafio: o título vem da primeira linha que sobra.
const NOT_A_TITLE = /^(problem( statement)?|statement|task|description|input|output)\s*:?$|^read the code below/i;

/** "Write a python function to remove duplicates." -> "Remove duplicates"; sem frase útil, usa o fallback. */
export function titleOf(contexto: string, fallback = 'Desafio gerado') {
  const firstLine = statementOf(contexto)
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !NOT_A_TITLE.test(l));
  if (!firstLine) return fallback;
  const action = firstLine.replace(/^write an? (python )?(function|program|script|class)( that| to)?\s+/i, '');
  const sentence = action.split(/(?<=[.!?])\s/)[0].replace(/[.:]\s*$/, '');
  return clip(sentence.charAt(0).toUpperCase() + sentence.slice(1), MAX_TITLE);
}

function tag(tags: string | undefined, name: string) {
  return tags?.match(new RegExp(`<${name}>(\\S+)`))?.[1];
}

function formatOf(desafio: DesafioIa): ChallengeFormat {
  const fromTag = FORMATS[tag(desafio.meta?.tags, 'formato') ?? ''];
  if (fromTag) return fromTag;
  if (/^class\s/m.test(desafio.codigo_limpo)) return 'CLASSE';
  return /^def\s/m.test(desafio.codigo_limpo) ? 'FUNCAO' : 'SCRIPT';
}

function difficultyOf(desafio: DesafioIa) {
  const value = Number(tag(desafio.meta?.tags, 'dif'));
  return Number.isInteger(value) ? Math.min(Math.max(value, 1), MAX_DIFFICULTY) : 1;
}

function fileNameOf(desafio: DesafioIa) {
  const name = desafio.codigo_limpo.match(/^(?:def|class)\s+(\w+)/m)?.[1];
  return clip(`${name ? name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() : 'main'}.py`, MAX_FILE_NAME);
}

/** O desafio sendo conferido e os itens do gabarito agrupados por linha, em ordem. */
interface Review {
  desafio: DesafioIa;
  byLine: [number, ItemGabaritoIa[]][];
}

/**
 * Chain of Responsibility: cada verificação confere uma regra do jogo e, se ela passa, entrega o desafio para a
 * próxima. A primeira que falha devolve o motivo, que aparece na fila do admin. Uma regra nova é uma classe nova
 * encaixada na corrente, sem mexer nas outras nem na conversão.
 */
abstract class ConversionCheck {
  private next: ConversionCheck | null = null;

  /** Liga a próxima verificação e a devolve, para encadear: a.setNext(b).setNext(c). */
  setNext(next: ConversionCheck): ConversionCheck {
    this.next = next;
    return next;
  }

  check(review: Review): string | null {
    return this.problem(review) ?? this.next?.check(review) ?? null;
  }

  protected abstract problem(review: Review): string | null;
}

class HasCode extends ConversionCheck {
  protected problem({ desafio }: Review) {
    return desafio.codigo_exibido?.trim() && desafio.codigo_limpo?.trim() ? null : 'O desafio veio sem código.';
  }
}

/** Escolher uma das categorias de uma linha deixaria a outra fora do gabarito e puniria quem a marcasse. */
class OneCategoryPerLine extends ConversionCheck {
  protected problem({ byLine }: Review) {
    for (const [line, items] of byLine) {
      const categories = unique(items.map((i) => i.categoria));
      if (categories.length > 1) {
        return `A linha ${line} tem mais de uma categoria (${categories.join(', ')}); o jogo aceita uma por linha.`;
      }
    }
    return null;
  }
}

class KnownCategories extends ConversionCheck {
  protected problem({ byLine }: Review) {
    const unknown = byLine.map(([, items]) => items[0].categoria).find((c) => !CATEGORIES.has(c));
    return unknown ? `Categoria desconhecida: ${unknown}.` : null;
  }
}

class LineCountInRange extends ConversionCheck {
  protected problem({ byLine }: Review) {
    const count = byLine.length;
    return count < MIN_LINES || count > MAX_LINES
      ? `O gabarito marca ${count} linhas; o jogo aceita de ${MIN_LINES} a ${MAX_LINES} (um problema por linha).`
      : null;
  }
}

class LinesInsideCode extends ConversionCheck {
  protected problem({ desafio, byLine }: Review) {
    const lines = lineCount(desafio.codigo_exibido);
    const outside = byLine.find(([line]) => line > lines);
    return outside ? `A linha ${outside[0]} do gabarito não existe no código.` : null;
  }
}

/** A corrente na ordem em que as regras são conferidas (as baratas e as que explicam melhor primeiro). */
const CHECKS = new HasCode();
CHECKS.setNext(new OneCategoryPerLine())
  .setNext(new KnownCategories())
  .setNext(new LineCountInRange())
  .setNext(new LinesInsideCode());

function groupByLine(gabarito: ItemGabaritoIa[]): [number, ItemGabaritoIa[]][] {
  const byLine = new Map<number, ItemGabaritoIa[]>();
  for (const item of gabarito) byLine.set(item.linha, [...(byLine.get(item.linha) ?? []), item]);
  return [...byLine.entries()].sort(([a], [b]) => a - b);
}

/** Um item por linha (os itens da mesma linha e categoria viram um só). Só roda depois da corrente passar. */
function toAnswers(byLine: [number, ItemGabaritoIa[]][]): ChallengeFromIa['answers'] {
  return byLine.map(([line, items]) => ({
    line,
    category: items[0].categoria as Category,
    rule: clip(unique(items.map((i) => i.regra)).join(', '), MAX_RULE),
    explanation: clip(unique(items.map((i) => i.explicacao)).join(' '), MAX_EXPLANATION),
  }));
}

/** O que a fila de revisão do admin mostra de um desafio gerado, nos termos do jogo. */
export interface QueuedChallenge {
  id: string;
  createdAt: string | null;
  attention: string | null;
  mandatoryReview: boolean;
  categories: string[];
  requested: string[];
  fullContext: string;
  generatorAnswers: ItemGabaritoIa[];
  suggestions: NonNullable<DesafioIa['sugestoes']>;
  reason: string | null;
  challenge:
    | (ChallengeFromIa & { lineCount: number })
    | { title: string; code: string; cleanCode: string; lineCount: number };
}

function previewOf(desafio: DesafioIa, conversion: Conversion): QueuedChallenge['challenge'] {
  if (conversion.ok) return { ...conversion.challenge, lineCount: lineCount(conversion.challenge.code) };
  return {
    title: titleOf(desafio.contexto),
    code: desafio.codigo_exibido,
    cleanCode: desafio.codigo_limpo,
    lineCount: lineCount(desafio.codigo_exibido),
  };
}

/** Traduz um desafio da fila: só este arquivo e o ia.ts conhecem os campos do serviço das IAs. */
export function toQueued(desafio: DesafioIa): QueuedChallenge {
  const conversion = convertFromIa(desafio);
  return {
    id: desafio.id,
    createdAt: desafio.meta?.criado_em ?? null,
    attention: desafio.meta?.atencao || null,
    mandatoryReview: desafio.status === 'revisao_obrigatoria',
    categories: desafio.categorias,
    requested: desafio.meta?.pedidas ?? [],
    // Para a revisão: o contexto como a IA 1 escreveu (com assinatura e exemplos), o gabarito do
    // gerador (pode ter mais de um item por linha) e as suspeitas que o auditor não confirmou.
    fullContext: desafio.contexto,
    generatorAnswers: desafio.gabarito,
    suggestions: desafio.sugestoes ?? [],
    reason: conversion.ok ? null : conversion.reason,
    challenge: previewOf(desafio, conversion),
  };
}

export function convertFromIa(desafio: DesafioIa): Conversion {
  const review: Review = { desafio, byLine: groupByLine(desafio.gabarito ?? []) };
  const reason = CHECKS.check(review);
  if (reason) return { ok: false, reason };
  return {
    ok: true,
    challenge: {
      title: titleOf(desafio.contexto, `Desafio ${fileNameOf(desafio)}`),
      context: clip(statementOf(desafio.contexto), MAX_CONTEXT),
      format: formatOf(desafio),
      difficulty: difficultyOf(desafio),
      fileName: fileNameOf(desafio),
      code: desafio.codigo_exibido,
      cleanCode: desafio.codigo_limpo,
      origin: 'IA',
      source: SOURCE_IA,
      sourceId: desafio.id,
      answers: toAnswers(review.byLine),
    },
  };
}
