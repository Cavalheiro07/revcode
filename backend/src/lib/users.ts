import type { User } from '@prisma/client';
import bcrypt from 'bcryptjs';

// Regras de usuário usadas por mais de um módulo (cadastro, conta, admin de usuários e desafios): hash e
// conferência de senha, o que pode sair na resposta e o erro de e-mail repetido do banco.

const BCRYPT_ROUNDS = 10;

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

export function isUniqueViolation(err: unknown) {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}
