import { describe, expect, it } from 'vitest';
import { convertFromIa, statementOf, titleOf } from '../src/lib/ia-conversao.js';
import { DESAFIO_LINHA_DUPLA, DESAFIO_LINHAS_DEMAIS, DESAFIO_OK } from './ia-fixtures.js';

describe('conversão de um desafio do gerador', () => {
  it('junta os itens da mesma linha e categoria e preenche os campos do banco', () => {
    const result = convertFromIa(DESAFIO_OK);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { challenge } = result;
    expect(challenge).toMatchObject({
      title: 'Remove duplicates from a given tuple',
      context: 'Write a python function to remove duplicates from a given tuple.',
      format: 'FUNCAO',
      difficulty: 2,
      fileName: 'unique_list.py',
      origin: 'IA',
      source: 'revcode-ia',
      sourceId: 'aaa111',
    });
    expect(challenge.answers.map((a) => [a.line, a.category])).toEqual([
      [1, 'codigo_morto'],
      [4, 'nome_generico'],
      [10, 'erro_vago'],
    ]);
    expect(challenge.answers[2].rule).toBe('ruff:E722, ruff:S110');
    expect(challenge.answers[2].explanation).toContain('silently swallows');
  });

  it('recusa linha com duas categorias: escolher uma deixaria a outra fora do gabarito', () => {
    const result = convertFromIa(DESAFIO_LINHA_DUPLA);
    expect(result).toEqual({ ok: false, reason: expect.stringContaining('A linha 4 tem mais de uma categoria') });
  });

  it('recusa gabarito com mais de 6 linhas', () => {
    const result = convertFromIa(DESAFIO_LINHAS_DEMAIS);
    expect(result).toEqual({ ok: false, reason: expect.stringContaining('marca 8 linhas') });
  });

  it('tira assinatura e exemplos do enunciado e acha o título', () => {
    expect(statementOf('Do it.\n\nSignature:\ndef f():\n\nExamples:\nassert f() == 1')).toBe('Do it.');
    expect(titleOf('Write a function that returns the sum of two numbers.')).toBe('Returns the sum of two numbers');
    expect(titleOf('Given N, print the answer.')).toBe('Given N, print the answer');
    expect(titleOf('Problem Statement\n\nTakahashi has N coins. Count them.')).toBe('Takahashi has N coins');
    expect(titleOf('Read the code below and mark every clean-code problem you find.', 'Desafio main.py')).toBe(
      'Desafio main.py',
    );
  });
});
