import type { DesafioIa } from '../src/lib/ia.js';

// Desafios no formato da fila do serviço das IAs (rota /admin/fila do api.py).

const CODIGO = `import json


def unique_List(l):
    new_l = []
    try:
        for x in l:
            if x not in new_l:
                new_l.append(x)
    except:
        pass
    return tuple(new_l)
`;

export const DESAFIO_OK: DesafioIa = {
  id: 'aaa111',
  status: 'aprovado',
  contexto:
    'Write a python function to remove duplicates from a given tuple.\n\nSignature:\ndef unique_List(list):\n\n' +
    'Examples:\nassert unique_List((10, 20, 10)) == (10, 20)',
  codigo_limpo:
    'def unique_List(list):\n    new_list = []\n    for x in list:\n        if x not in new_list:\n' +
    '            new_list.append(x)\n    return tuple(new_list)\n',
  codigo_exibido: CODIGO,
  categorias: ['codigo_morto', 'erro_vago', 'nome_generico'],
  gabarito: [
    { linha: 1, categoria: 'codigo_morto', grupo: null, regra: 'ruff:F401', explicacao: 'The import is never used.' },
    {
      linha: 4,
      categoria: 'nome_generico',
      grupo: null,
      regra: 'ast:nome_parametro',
      explicacao: 'The parameter name does not describe what it holds.',
    },
    {
      linha: 10,
      categoria: 'erro_vago',
      grupo: null,
      regra: 'ruff:E722',
      explicacao: 'A bare except catches everything.',
    },
    {
      linha: 10,
      categoria: 'erro_vago',
      grupo: null,
      regra: 'ruff:S110',
      explicacao: '`except ...: pass` silently swallows the error.',
    },
  ],
  sugestoes: [],
  meta: { tags: '<op>filtrar <dif>2 <formato>funcao <usa>list', atencao: '', criado_em: '2026-10-19 14:20:00' },
};

/** Duas categorias na mesma linha: não cabe no gabarito de um problema por linha. */
export const DESAFIO_LINHA_DUPLA: DesafioIa = {
  ...DESAFIO_OK,
  id: 'bbb222',
  status: 'revisao_obrigatoria',
  gabarito: [
    ...DESAFIO_OK.gabarito,
    {
      linha: 4,
      categoria: 'efeito_colateral',
      grupo: null,
      regra: 'ruff:B006',
      explicacao: 'Mutable default argument.',
    },
  ],
  meta: { ...DESAFIO_OK.meta, atencao: 'The examples were corrected by the consensus.' },
};

/** Bloco duplicado: 8 linhas marcadas, mais que os 6 problemas do jogo. */
export const DESAFIO_LINHAS_DEMAIS: DesafioIa = {
  ...DESAFIO_OK,
  id: 'ccc333',
  gabarito: [1, 2, 3, 4, 5, 6, 7, 8].map((linha) => ({
    linha,
    categoria: 'duplicacao',
    grupo: 1,
    regra: 'ast:duplicacao',
    explicacao: 'This block is duplicated elsewhere.',
  })),
};
