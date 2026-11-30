import type { PrismaClient, User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { conflict } from './errors.js';

// Regras de usuário usadas por mais de um módulo (cadastro, conta, admin de usuários e desafios): hash e
// conferência de senha, o que pode sair na resposta e o erro de e-mail repetido do banco.

const BCRYPT_ROUNDS = 10;
const PASSWORD_STAMP_LENGTH = 16;

export function publicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS);
export const checkPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/** Impressão digital da senha que vai no token: trocar a senha invalida os tokens emitidos antes. */
export const passwordStamp = (passwordHash: string) =>
  createHash('sha256').update(passwordHash).digest('base64url').slice(0, PASSWORD_STAMP_LENGTH);

export const tokenPayload = (user: User) => ({
  sub: user.id,
  role: user.role,
  pwd: passwordStamp(user.passwordHash),
});

/** Nunca deixa o sistema sem nenhum administrador (admin de usuários e exclusão da própria conta). */
export async function assertKeepsAnAdmin(prisma: PrismaClient, user: User) {
  if (user.role !== 'ADMIN') return;
  const admins = await prisma.user.count({ where: { role: 'ADMIN' } });
  if (admins <= 1) throw conflict('LAST_ADMIN', 'Este é o único administrador: promova outra pessoa antes.');
}

export function isUniqueViolation(err: unknown) {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}
