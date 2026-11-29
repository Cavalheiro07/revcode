import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FormMessage } from '../../components/Status.jsx';
import { api } from '../../lib/api.js';
import { useFormStatus } from '../../lib/useFormStatus.js';
import { translate, useT } from '../../i18n/index.jsx';

const MAX_IMPORT = 100;

const EXAMPLE = JSON.stringify(
  [
    {
      title: 'Somar os pares de uma lista',
      context: 'Receba uma lista de inteiros e devolva a soma dos números pares.',
      format: 'FUNCAO',
      difficulty: 1,
      fileName: 'pares.py',
      origin: 'IA',
      code: 'def f(l):\n    s = 0\n    for x in l:\n        if x % 2 == 0:\n            s = s + x\n    return s',
      cleanCode: 'def sum_even(numbers):\n    return sum(n for n in numbers if n % 2 == 0)',
      answers: [
        {
          line: 1,
          category: 'nome_generico',
          rule: 'ast:nome_funcao',
          explanation: 'O nome da função não diz o que ela faz.',
        },
        {
          line: 2,
          category: 'nome_generico',
          rule: 'ast:nome_variavel',
          explanation: '"s" não descreve o acumulador.',
        },
        { line: 5, category: 'duplicacao', rule: 'ruff:PLR6104', explanation: 'Use += em vez de repetir a variável.' },
      ],
    },
  ],
  null,
  2,
);

// Aceita a lista pura ou o corpo completo da API ({ challenges: [...] }).
function parse(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(translate('JSON inválido: {msg}', { msg: err.message }));
  }
  const challenges = Array.isArray(data) ? data : data?.challenges;
  if (!Array.isArray(challenges))
    throw new Error(translate('Envie uma lista de desafios ou um objeto com "challenges".'));
  if (challenges.length === 0) throw new Error(translate('A lista está vazia.'));
  if (challenges.length > MAX_IMPORT) throw new Error(translate('No máximo {n} desafios por lote.', { n: MAX_IMPORT }));
  return challenges;
}

export default function ChallengeImport() {
  const t = useT();
  const [text, setText] = useState('');
  const [publish, setPublish] = useState(false);
  const [result, setResult] = useState(null);
  const form = useFormStatus();

  async function loadFile(e) {
    const file = e.target.files?.[0];
    if (file) setText(await file.text());
    e.target.value = '';
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setResult(null);
    let challenges;
    try {
      challenges = parse(text);
    } catch (err) {
      return form.fail(err.message);
    }
    await form.run(async () => {
      setResult(await api('/admin/challenges/import', { method: 'POST', body: { publish, challenges } }));
    }, null);
  }

  return (
    <>
      <div className="challenge-head__copy">
        <Link to="/admin/desafios" className="small">
          {t('← Desafios')}
        </Link>
        <h1 className="page-title page-title--sm">{t('Importar desafios')}</h1>
        <p className="text-2">
          {t(
            'Até {n} desafios de uma vez, no mesmo formato do cadastro. É tudo ou nada: se um item tiver erro, nenhum entra.',
            { n: MAX_IMPORT },
          )}
        </p>
      </div>

      <form className="card account-card" onSubmit={handleSubmit}>
        <div className="row-gap row-gap--sm">
          <label className="btn btn--secondary btn--sm file-btn">
            {t('Abrir arquivo .json')}
            <input type="file" accept="application/json,.json" onChange={loadFile} />
          </label>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setText(EXAMPLE)}>
            {t('Colar exemplo')}
          </button>
        </div>
        <label className="field">
          <span className="field__label">{t('JSON')}</span>
          <textarea
            className="input textarea textarea--code"
            rows={18}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            placeholder={t(
              '[{ "title": "…", "context": "…", "format": "FUNCAO", "difficulty": 2, "fileName": "x.py", "code": "…", "cleanCode": "…", "answers": [ … ] }]',
            )}
            required
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
          {t('Já publicar (senão entram como rascunho)')}
        </label>
        <FormMessage error={form.error} />
        {result && (
          <div className="form-msg form-msg--ok" role="status">
            {result.count} {result.count === 1 ? t('desafio importado') : t('desafios importados')}
            {publish ? ` ${result.count === 1 ? t('e publicado') : t('e publicados')}` : ` ${t('como rascunho')}`}.{' '}
            <Link to={publish ? '/admin/desafios?status=PUBLISHED' : '/admin/desafios?status=DRAFT'}>
              {t('Ver na lista')}
            </Link>
          </div>
        )}
        <div>
          <button type="submit" className="btn btn--primary" disabled={form.busy}>
            {form.busy ? t('Importando…') : t('Importar')}
          </button>
        </div>
      </form>
    </>
  );
}
