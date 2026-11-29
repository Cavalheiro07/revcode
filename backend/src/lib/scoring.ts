import type { Category } from '@prisma/client';

// Mesma regra do front: acerto +10, marcação errada −5, deixou passar 0.
export const POINTS = { hit: 10, wrong: -5, missed: 0 } as const;

export interface AnswerItem {
  line: number;
  category: Category;
  rule: string;
  explanation: string;
}

export interface Mark {
  line: number;
  category: Category;
}

export type LineStatus = 'HIT' | 'WRONG' | 'MISSED';

export interface LineResult {
  line: number;
  status: LineStatus;
  markedCategory: Category | null;
  correctCategory: Category | null;
  rule: string | null;
  explanation: string | null;
}

export interface Evaluation {
  hits: number;
  wrong: number;
  missed: number;
  total: number;
  points: number;
  lines: LineResult[];
}

// Uma linha certa com a categoria errada conta como marcação errada.
export function evaluate(answers: AnswerItem[], marks: Mark[]): Evaluation {
  const byLine = new Map(answers.map((a) => [a.line, a]));
  const marked = new Set(marks.map((m) => m.line));
  const lines: LineResult[] = [];

  for (const mark of marks) {
    const answer = byLine.get(mark.line);
    lines.push({
      line: mark.line,
      status: answer && answer.category === mark.category ? 'HIT' : 'WRONG',
      markedCategory: mark.category,
      correctCategory: answer?.category ?? null,
      rule: answer?.rule ?? null,
      explanation: answer?.explanation ?? null,
    });
  }

  for (const answer of answers) {
    if (marked.has(answer.line)) continue;
    lines.push({
      line: answer.line,
      status: 'MISSED',
      markedCategory: null,
      correctCategory: answer.category,
      rule: answer.rule,
      explanation: answer.explanation,
    });
  }

  lines.sort((a, b) => a.line - b.line);
  const hits = lines.filter((l) => l.status === 'HIT').length;
  const wrong = lines.filter((l) => l.status === 'WRONG').length;
  const missed = lines.filter((l) => l.status === 'MISSED').length;

  return {
    hits,
    wrong,
    missed,
    total: answers.length,
    points: hits * POINTS.hit + wrong * POINTS.wrong + missed * POINTS.missed,
    lines,
  };
}
