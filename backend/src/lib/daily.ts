import type { Challenge, ChallengeAnswer, PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { localDate, ymdToDate, type Ymd } from './dates.js';

export const DAILY_SIZE = 2;
/** Desafios extras por dia para quem é premium. */
export const BONUS_SIZE = 2;

export function todayOf(app: FastifyInstance): Ymd {
  return localDate(app.deps.clock.now(), app.deps.config.TIMEZONE);
}

export type DailyRow = { position: number; bonus: boolean; challenge: Challenge & { answers: ChallengeAnswer[] } };

function findDaily(prisma: PrismaClient, date: Ymd) {
  return prisma.dailyChallenge
    .findMany({
      where: { date: ymdToDate(date) },
      orderBy: { position: 'asc' },
      include: { challenge: { include: { answers: true } } },
    })
    .then((rows) => rows.map((r) => ({ ...r, bonus: false })));
}

/**
 * Desafios de uma data. Se ninguém definiu, escolhe os desafios publicados mais antigos
 * que nunca caíram em nenhum dia e grava a escolha, para que todos recebam os mesmos.
 * Nunca reaproveita um desafio já usado: quem já jogou veria ele como feito.
 * Se o banco acabar, o dia vem com menos desafios (ou nenhum) até alguém publicar mais.
 */
export async function resolveDaily(prisma: PrismaClient, date: Ymd): Promise<DailyRow[]> {
  const existing = await findDaily(prisma, date);
  if (existing.length > 0) return existing;

  const used = await prisma.dailyChallenge.findMany({ select: { challengeId: true }, distinct: ['challengeId'] });
  const usedIds = used.map((u) => u.challengeId);
  const picks = await prisma.challenge.findMany({
    where: { status: 'PUBLISHED', id: { notIn: usedIds } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: DAILY_SIZE,
    select: { id: true },
  });
  if (picks.length === 0) return [];

  // skipDuplicates + releitura: duas requisições simultâneas acabam com a mesma escolha.
  await prisma.dailyChallenge.createMany({
    data: picks.map((p, i) => ({ date: ymdToDate(date), position: i + 1, challengeId: p.id })),
    skipDuplicates: true,
  });
  return findDaily(prisma, date);
}

export type DailyState = 'AVAILABLE' | 'LOCKED' | 'DONE';

/** O desafio de uma posição só libera depois que todos os anteriores foram enviados. */
export function dailyStates(rows: DailyRow[], doneIds: Set<string>): Map<string, DailyState> {
  const states = new Map<string, DailyState>();
  let previousDone = true;
  for (const row of rows) {
    const done = doneIds.has(row.challenge.id);
    states.set(row.challenge.id, done ? 'DONE' : previousDone ? 'AVAILABLE' : 'LOCKED');
    previousDone = previousDone && done;
  }
  return states;
}

/**
 * Desafios extras do plano premium. Não são gravados no calendário: saem dos publicados que nunca foram
 * agendados e que a pessoa ainda não fez, do mais novo para o mais antigo (o sorteio automático do dia pega os
 * mais antigos, então os dois quase nunca disputam o mesmo desafio). O teto é BONUS_SIZE por dia: os que a pessoa
 * já fez hoje contam, e só sobram os que faltam para completar.
 */
export async function resolveBonus(
  prisma: PrismaClient,
  date: Ymd,
  userId: string,
  dailyIds: string[],
): Promise<DailyRow[]> {
  const doneToday = await prisma.submission.findMany({
    where: { userId, date: ymdToDate(date), challengeId: { notIn: dailyIds } },
    orderBy: { createdAt: 'asc' },
    include: { challenge: { include: { answers: true } } },
  });
  const remaining = Math.max(0, BONUS_SIZE - doneToday.length);
  const pending = remaining === 0 ? [] : await bonusPool(prisma, userId, remaining);
  return [...doneToday.map((s) => s.challenge), ...pending].map((challenge, i) => ({
    position: DAILY_SIZE + i + 1,
    bonus: true,
    challenge,
  }));
}

/** Quantos extras ainda estariam disponíveis (para mostrar a quem não é premium o que está perdendo). */
export async function countBonusPool(prisma: PrismaClient, userId: string) {
  return (await bonusPool(prisma, userId, BONUS_SIZE)).length;
}

async function bonusPool(prisma: PrismaClient, userId: string, take: number) {
  const [scheduled, mine] = await Promise.all([
    prisma.dailyChallenge.findMany({ select: { challengeId: true }, distinct: ['challengeId'] }),
    prisma.submission.findMany({ where: { userId }, select: { challengeId: true } }),
  ]);
  return prisma.challenge.findMany({
    where: { status: 'PUBLISHED', id: { notIn: [...scheduled, ...mine].map((r) => r.challengeId) } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    include: { answers: true },
  });
}
