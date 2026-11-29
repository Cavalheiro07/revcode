// Seed idempotente: admin, usuário de demonstração e desafios iniciais (os 2 do front + 3 extras).
// Rode com `npm run db:seed` (ou `docker compose exec api npm run db:seed`).
import { PrismaClient, type Category, type ChallengeFormat } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

interface SeedChallenge {
  id: string;
  title: string;
  context: string;
  format: ChallengeFormat;
  difficulty: number;
  fileName: string;
  source?: string;
  sourceId?: string;
  code: string;
  cleanCode: string;
  answers: { line: number; category: Category; rule: string; explanation: string }[];
}

const CHALLENGES: SeedChallenge[] = [
  {
    id: 'seed-codenet-p02993',
    title: 'Verificar se um código de 4 dígitos é seguro',
    context: 'Leia um código de 4 dígitos S. Ele é "Bad" se tiver dois dígitos iguais seguidos, senão é "Good".',
    format: 'SCRIPT',
    difficulty: 2,
    fileName: 'seguranca.py',
    source: 'codenet',
    sourceId: 'p02993',
    code: `S = input()
for i in range(9):
    hikaku = str(i) + str(i)
    # print(hikaku)
    if (hikaku in S) == True:
        result = "Bad"
        break
    else:
        result = "Good"
print(result)`,
    cleanCode: `code = input()
for i in range(9):
    hikaku = str(i) + str(i)
    if hikaku in code:
        result = "Bad"
        break
    else:
        result = "Good"
print(result)`,
    answers: [
      {
        line: 1,
        category: 'nome_generico',
        rule: 'ast:nome_variavel',
        explanation: 'The variable name does not describe what it holds.',
      },
      {
        line: 4,
        category: 'comentario_ruim',
        rule: 'ruff:ERA001',
        explanation: 'Commented-out code is noise; delete it (version control keeps the history).',
      },
      {
        line: 5,
        category: 'condicional_confusa',
        rule: 'ruff:E712',
        explanation: 'Comparing with True/False is redundant; use the value (or `not value`) directly.',
      },
    ],
  },
  {
    id: 'seed-grade-status',
    title: 'Aprovar aluno pela média das notas positivas',
    context:
      'Receba uma lista de notas e devolva "approved" se a média das notas positivas passar da nota de corte, senão "failed".',
    format: 'FUNCAO',
    difficulty: 2,
    fileName: 'notas.py',
    code: `def calc(lst):
    total = 0
    count = 0
    for x in lst:
        if x > 0:
            total += x
            count += 1
    if count == 0:
        return
    average = total / count
    doubled = average * 2
    if average > 7.5:
        return "approved"
    return "failed"`,
    cleanCode: `PASSING_GRADE = 7.5


def grade_status(grades):
    total = 0
    count = 0
    for grade in grades:
        if grade > 0:
            total += grade
            count += 1
    if count == 0:
        return "failed"
    average = total / count
    if average > PASSING_GRADE:
        return "approved"
    return "failed"`,
    answers: [
      {
        line: 1,
        category: 'nome_generico',
        rule: 'ast:nome_funcao',
        explanation: 'The function and parameter names do not say what they compute or hold.',
      },
      {
        line: 9,
        category: 'retorno_inconsistente',
        rule: 'ruff:RET502',
        explanation: 'This path returns None while the others return a string.',
      },
      { line: 11, category: 'codigo_morto', rule: 'ruff:F841', explanation: 'This value is computed but never used.' },
      {
        line: 12,
        category: 'magic_values',
        rule: 'ruff:PLR2004',
        explanation: '7.5 is a magic number; give it a name such as PASSING_GRADE.',
      },
    ],
  },
  {
    id: 'seed-count-pairs',
    title: 'Contar pares que somam um alvo',
    context: 'Receba uma lista de números e um alvo, e conte quantos pares diferentes somam exatamente o alvo.',
    format: 'FUNCAO',
    difficulty: 2,
    fileName: 'pares.py',
    code: `def count_pairs(numbers, target):
    c = 0
    result = []
    for i in range(len(numbers)):
        # loop over the rest of the list
        for j in range(i + 1, len(numbers)):
            if numbers[i] + numbers[j] == target:
                c = c + 1
    return c`,
    cleanCode: `def count_pairs(numbers, target):
    pair_count = 0
    for i in range(len(numbers)):
        for j in range(i + 1, len(numbers)):
            if numbers[i] + numbers[j] == target:
                pair_count = pair_count + 1
    return pair_count`,
    answers: [
      {
        line: 2,
        category: 'nome_generico',
        rule: 'ast:nome_variavel',
        explanation: 'The variable name does not describe what it holds.',
      },
      { line: 3, category: 'codigo_morto', rule: 'ruff:F841', explanation: 'This list is created but never used.' },
      {
        line: 5,
        category: 'comentario_ruim',
        rule: 'ast:comentario_redundante',
        explanation: 'The comment only repeats what the code already says.',
      },
    ],
  },
  {
    id: 'seed-validate-password',
    title: 'Validar uma senha',
    context: 'Uma senha é válida se tiver pelo menos 8 caracteres e pelo menos um dígito.',
    format: 'FUNCAO',
    difficulty: 1,
    fileName: 'senha.py',
    code: `def validate_password(p):
    if len(p) < 8:
        return False
    if any(ch.isdigit() for ch in p) == False:
        return False
    return True`,
    cleanCode: `MIN_PASSWORD_LENGTH = 8


def validate_password(password):
    if len(password) < MIN_PASSWORD_LENGTH:
        return False
    if not any(ch.isdigit() for ch in password):
        return False
    return True`,
    answers: [
      {
        line: 1,
        category: 'nome_generico',
        rule: 'ast:nome_parametro',
        explanation: 'The parameter name does not describe what it holds.',
      },
      {
        line: 2,
        category: 'magic_values',
        rule: 'ruff:PLR2004',
        explanation: '8 is a magic number; give it a name such as MIN_PASSWORD_LENGTH.',
      },
      {
        line: 4,
        category: 'condicional_confusa',
        rule: 'ruff:E712',
        explanation: 'Comparing with True/False is redundant; use `not value` instead.',
      },
    ],
  },
  {
    id: 'seed-normalize-scores',
    title: 'Normalizar pontuações pelo maior valor',
    context: 'Receba uma lista de pontuações e devolva cada uma dividida pela maior, em ordem crescente.',
    format: 'FUNCAO',
    difficulty: 3,
    fileName: 'normalizar.py',
    code: `def normalize_scores(scores):
    if not scores:
        return
    scores.sort()
    top = scores[-1]
    result = []
    for s in scores:
        result.append(s / top)
    return result`,
    cleanCode: `def normalize_scores(scores):
    if not scores:
        return []
    top = max(scores)
    return [score / top for score in sorted(scores)]`,
    answers: [
      {
        line: 3,
        category: 'retorno_inconsistente',
        rule: 'ruff:RET502',
        explanation: 'This path returns None while the other returns a list.',
      },
      {
        line: 4,
        category: 'efeito_colateral',
        rule: 'ast:muta_argumento',
        explanation: "Sorting the argument in place changes the caller's list.",
      },
      {
        line: 7,
        category: 'nome_generico',
        rule: 'ast:nome_variavel',
        explanation: 'The loop variable name does not describe what it holds.',
      },
    ],
  },
];

async function upsertUser(email: string, name: string, password: string, role: 'USER' | 'ADMIN') {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  return prisma.user.create({ data: { email, name, role, passwordHash: await bcrypt.hash(password, 10) } });
}

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL ?? 'admin@revcode.dev').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD ?? 'admin12345';
  await upsertUser(adminEmail, 'Administrador', adminPassword, 'ADMIN');
  await upsertUser('demo@revcode.dev', 'Pessoa Demo', 'demo12345', 'USER');

  let created = 0;
  // Um por vez, para a ordem de criação definir quais caem primeiro no dia.
  for (const { answers, ...challenge } of CHALLENGES) {
    const exists = await prisma.challenge.findUnique({ where: { id: challenge.id } });
    if (exists) continue;
    await prisma.challenge.create({
      data: { ...challenge, status: 'PUBLISHED', origin: 'SEED', answers: { create: answers } },
    });
    created += 1;
  }
  console.log(`Seed ok: admin ${adminEmail}, demo@revcode.dev, ${created} desafio(s) novo(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
