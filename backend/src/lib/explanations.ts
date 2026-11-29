import type { Language } from './preferences.js';

// As explicações do gabarito nascem em inglês (tabela EXPLICACOES do serviço das IAs, e o seed). Quem prefere
// português vê a tradução abaixo; o que não tiver tradução aparece como está. Uma linha pode ter várias
// explicações coladas (o mesmo trecho dispara duas regras), então cada frase é traduzida separadamente.
const PT: [string, string][] = [
  // --- serviço das IAs (ia/common.py, EXPLICACOES) ---
  [
    'Bare `except:` catches everything, even KeyboardInterrupt and SystemExit, and hides the real error.',
    '`except:` sem tipo captura tudo, até KeyboardInterrupt e SystemExit, e esconde o erro real.',
  ],
  [
    'Catching the generic `Exception` hides which failure was expected; catch the specific exception.',
    'Capturar a `Exception` genérica esconde qual falha era esperada; capture a exceção específica.',
  ],
  [
    '`except ...: pass` silently swallows the error, so failures go unnoticed.',
    '`except ...: pass` engole o erro em silêncio, e as falhas passam despercebidas.',
  ],
  [
    '`except ...: continue` silently skips failures without handling them.',
    '`except ...: continue` pula as falhas em silêncio, sem tratá-las.',
  ],
  [
    'Mutable default argument: the same list/dict is shared between calls and keeps state.',
    'Argumento padrão mutável: a mesma lista/dicionário é compartilhada entre as chamadas e guarda estado.',
  ],
  [
    'Modifying a global variable makes the function depend on and change hidden state.',
    'Modificar uma variável global faz a função depender de um estado escondido e alterá-lo.',
  ],
  ['The variable is assigned but never used.', 'A variável recebe um valor, mas nunca é usada.'],
  ['The import is never used.', 'O import nunca é usado.'],
  [
    'This name is redefined before being used, so the first definition is dead code.',
    'Este nome é redefinido antes de ser usado, então a primeira definição é código morto.',
  ],
  [
    'Commented-out code is noise; delete it (version control keeps the history).',
    'Código comentado é ruído; apague-o (o controle de versão guarda o histórico).',
  ],
  [
    'Compare with None using `is` / `is not`, not `==` / `!=`.',
    'Compare com None usando `is` / `is not`, não `==` / `!=`.',
  ],
  [
    'Comparing with True/False is redundant; use the value (or `not value`) directly.',
    'Comparar com True/False é redundante; use o valor (ou `not valor`) diretamente.',
  ],
  [
    'Nested `if` statements can be merged into a single condition with `and`.',
    '`if` aninhados podem virar uma única condição com `and`.',
  ],
  [
    'The `if` only returns True/False; return the condition directly.',
    'O `if` só devolve True/False; devolva a condição diretamente.',
  ],
  ['`not a == b` is harder to read than `a != b`.', '`not a == b` é mais difícil de ler do que `a != b`.'],
  ['`not a != b` is harder to read than `a == b`.', '`not a != b` é mais difícil de ler do que `a == b`.'],
  [
    'Double negation (`not not x`) is confusing; use the value directly.',
    'Dupla negação (`not not x`) confunde; use o valor diretamente.',
  ],
  [
    '`return None` is spelled out where no value is returned; a bare `return` is clearer.',
    '`return None` escrito onde não há valor retornado; um `return` simples é mais claro.',
  ],
  [
    'Bare `return` in a function that returns values elsewhere; return an explicit value.',
    '`return` simples numa função que retorna valores em outros caminhos; retorne um valor explícito.',
  ],
  [
    'Some paths return a value and others fall off the end (implicit None).',
    'Alguns caminhos retornam um valor e outros chegam ao fim da função (None implícito).',
  ],
  ['The function name does not say what the function does.', 'O nome da função não diz o que ela faz.'],
  ['The parameter name does not describe what it holds.', 'O nome do parâmetro não descreve o que ele guarda.'],
  ['The variable name does not describe what it holds.', 'O nome da variável não descreve o que ela guarda.'],
  [
    'Unexplained number literal; give it a named constant.',
    'Número solto, sem explicação; dê a ele uma constante com nome.',
  ],
  [
    'The same string literal is repeated in comparisons; give it a named constant.',
    'A mesma string literal se repete em comparações; dê a ela uma constante com nome.',
  ],
  [
    'The function modifies an argument it received, a side effect the caller may not expect.',
    'A função modifica um argumento que recebeu, um efeito colateral que quem chama pode não esperar.',
  ],
  [
    'This code never runs: it comes after a return/raise/break/continue.',
    'Este código nunca executa: vem depois de um return/raise/break/continue.',
  ],
  [
    'Some paths return a value and others reach the end of the function (implicit None).',
    'Alguns caminhos retornam um valor e outros chegam ao fim da função (None implícito).',
  ],
  [
    'Deeply nested conditionals are hard to follow; use early returns or extract functions.',
    'Condicionais muito aninhadas são difíceis de seguir; use retornos antecipados ou extraia funções.',
  ],
  [
    'This block is duplicated elsewhere; extract it into a function or a loop.',
    'Este bloco está duplicado em outro lugar; extraia-o para uma função ou um laço.',
  ],
  [
    'The function both computes a result and does I/O (print/input/open).',
    'A função calcula um resultado e também faz entrada/saída (print/input/open).',
  ],
  [
    'The numbers in this comment do not match the code below it.',
    'Os números deste comentário não batem com o código logo abaixo.',
  ],
  ['This variable is assigned but never used.', 'Esta variável recebe um valor, mas nunca é usada.'],
  [
    'Leftover template comment: it says nothing about the code.',
    'Comentário de modelo que sobrou: não diz nada sobre o código.',
  ],
  // --- seed (backend/prisma/seed.ts) ---
  [
    "Sorting the argument in place changes the caller's list.",
    'Ordenar o argumento no próprio lugar altera a lista de quem chamou a função.',
  ],
  [
    '7.5 is a magic number; give it a name such as PASSING_GRADE.',
    '7.5 é um número mágico; dê a ele um nome, como NOTA_MINIMA.',
  ],
  [
    '8 is a magic number; give it a name such as MIN_PASSWORD_LENGTH.',
    '8 é um número mágico; dê a ele um nome, como TAMANHO_MINIMO_SENHA.',
  ],
  [
    'Comparing with True/False is redundant; use `not value` instead.',
    'Comparar com True/False é redundante; use `not valor`.',
  ],
  ['The comment only repeats what the code already says.', 'O comentário só repete o que o código já diz.'],
  [
    'The function and parameter names do not say what they compute or hold.',
    'Os nomes da função e do parâmetro não dizem o que eles calculam ou guardam.',
  ],
  [
    'The loop variable name does not describe what it holds.',
    'O nome da variável do laço não descreve o que ela guarda.',
  ],
  ['This list is created but never used.', 'Esta lista é criada, mas nunca é usada.'],
  [
    'This path returns None while the other returns a list.',
    'Este caminho retorna None enquanto o outro retorna uma lista.',
  ],
  [
    'This path returns None while the others return a string.',
    'Este caminho retorna None enquanto os outros retornam uma string.',
  ],
  ['This value is computed but never used.', 'Este valor é calculado, mas nunca é usado.'],
];

// Frases maiores primeiro: "Commented-out code..." não pode perder para um trecho contido nela.
const PT_BY_LENGTH = [...PT].sort((a, b) => b[0].length - a[0].length);

/** A explicação no idioma escolhido. Em inglês, ou sem tradução conhecida, devolve o texto original. */
export function localizeExplanation(explanation: string | null, language: Language): string | null {
  if (explanation === null || language === 'en') return explanation;
  let text = explanation;
  for (const [en, pt] of PT_BY_LENGTH) text = text.split(en).join(pt);
  return text;
}
