import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ConfirmButton, StatusPill } from '../../components/admin/AdminUi.jsx';
import CodeText from '../../components/CodeText.jsx';
import { CloseIcon } from '../../components/Icons.jsx';
import { ErrorBox, FormMessage, Loading } from '../../components/Status.jsx';
import { CATEGORIES, categoryLabel } from '../../data/categories.js';
import { FORMATS, MAX_ANSWERS, MIN_ANSWERS, ORIGINS } from '../../lib/admin.js';
import { api } from '../../lib/api.js';
import { codeLines } from '../../lib/format.js';
import { useFormStatus } from '../../lib/useFormStatus.js';
import { translate, useT } from '../../i18n/index.jsx';

const FIELDS = [
  'title',
  'context',
  'format',
  'difficulty',
  'fileName',
  'origin',
  'source',
  'sourceId',
  'code',
  'cleanCode',
];
const EMPTY_ANSWER = { line: '', category: '', rule: '', explanation: '' };
const EMPTY = {
  title: '',
  context: '',
  format: 'FUNCAO',
  difficulty: 2,
  fileName: '',
  origin: 'MANUAL',
  source: '',
  sourceId: '',
  code: '',
  cleanCode: '',
};

// Do formato da API para o estado do formulário (campos nulos viram texto vazio).
function toForm(c) {
  const form = Object.fromEntries(FIELDS.map((k) => [k, c[k] ?? '']));
  const answers = c.answers.map(({ line, category, rule, explanation }) => ({
    line: String(line),
    category,
    rule,
    explanation,
  }));
  return { form, answers };
}

function toBody(form, answers) {
  return {
    ...form,
    title: form.title.trim(),
    context: form.context.trim(),
    fileName: form.fileName.trim(),
    difficulty: Number(form.difficulty),
    source: form.source.trim() || null,
    sourceId: form.sourceId.trim() || null,
    answers: answers.map((a) => ({
      ...a,
      line: Number(a.line),
      rule: a.rule.trim(),
      explanation: a.explanation.trim(),
    })),
  };
}

// Mesmas regras da API, para avisar antes de enviar.
function validate(body) {
  const lines = codeLines(body.code).length;
  if (body.answers.length < MIN_ANSWERS || body.answers.length > MAX_ANSWERS) {
    return translate('O gabarito precisa ter de {min} a {max} itens.', { min: MIN_ANSWERS, max: MAX_ANSWERS });
  }
  const seen = new Set();
  for (const [i, a] of body.answers.entries()) {
    const n = translate('Item {n} do gabarito', { n: i + 1 });
    if (!Number.isInteger(a.line) || a.line < 1) return `${n}: ${translate('informe a linha.')}`;
    if (a.line > lines)
      return `${n}: ${translate('a linha {line} não existe no código ({lines} linhas).', { line: a.line, lines })}`;
    if (seen.has(a.line)) return `${n}: ${translate('a linha {line} aparece duas vezes.', { line: a.line })}`;
    seen.add(a.line);
    if (!a.category) return `${n}: ${translate('escolha a categoria.')}`;
    if (!a.rule) return `${n}: ${translate('informe a regra.')}`;
    if (!a.explanation) return `${n}: ${translate('escreva a explicação.')}`;
  }
  return null;
}

function TextField({ label, hint, ...props }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input className="input" {...props} />
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  );
}

function CodePreview({ code, marked }) {
  const t = useT();
  return (
    <div className="code">
      <div className="code__bar">
        <span>{t('Prévia com números de linha')}</span>
      </div>
      <div className="code__body code__body--scroll">
        {codeLines(code).map((text, i) => (
          <div key={i} className={`code-row code-row--compact${marked.has(i + 1) ? ' code-row--marked' : ''}`}>
            <span className="code-row__no">{i + 1}</span>
            <CodeText line={text} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ChallengeEdit() {
  const t = useT();
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const location = useLocation();

  const [original, setOriginal] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [answers, setAnswers] = useState(() => Array.from({ length: MIN_ANSWERS }, () => ({ ...EMPTY_ANSWER })));
  const save = useFormStatus();
  const { succeed } = save;
  const action = useFormStatus();

  useEffect(() => {
    if (isNew) return undefined;
    let alive = true;
    setLoadError(null);
    api(`/admin/challenges/${id}`)
      .then((c) => {
        if (!alive) return;
        setOriginal(c);
        const next = toForm(c);
        setForm(next.form);
        setAnswers(next.answers);
      })
      .catch((err) => alive && setLoadError(err));
    return () => {
      alive = false;
    };
  }, [id, isNew, attempt]);

  // Mensagem deixada pela criação ao abrir o desafio recém-criado.
  useEffect(() => {
    if (location.state?.ok) succeed(translate(location.state.ok));
  }, [location.state, succeed]);

  const saved = useMemo(() => (original ? toBody(toForm(original).form, toForm(original).answers) : null), [original]);
  const body = toBody(form, answers);
  const changes = saved
    ? Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(saved[k])))
    : body;
  const dirty = Object.keys(changes).length > 0;
  const used = (original?._count.submissions ?? 0) > 0;
  const marked = new Set(body.answers.map((a) => a.line));

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setAnswer = (i, key, value) => setAnswers((list) => list.map((a, j) => (j === i ? { ...a, [key]: value } : a)));

  async function handleSubmit(e) {
    e.preventDefault();
    if (!dirty) return save.fail(t('Nada para salvar.'));
    const problem = validate(body);
    if (problem) return save.fail(problem);
    if (isNew) {
      await save.run(async () => {
        const created = await api('/admin/challenges', { method: 'POST', body });
        navigate(`/admin/desafios/${created.id}`, { replace: true, state: { ok: 'Desafio criado como rascunho.' } });
      }, null);
      return;
    }
    await save.run(async () => {
      setOriginal(await api(`/admin/challenges/${id}`, { method: 'PATCH', body: changes }));
    }, t('Alterações salvas.'));
  }

  async function changeStatus(verb, ok) {
    await action.run(async () => setOriginal(await api(`/admin/challenges/${id}/${verb}`, { method: 'POST' })), ok);
  }

  async function remove() {
    const ok = await action.run(() => api(`/admin/challenges/${id}`, { method: 'DELETE' }), null);
    if (ok) navigate('/admin/desafios', { replace: true });
  }

  if (!isNew && loadError) return <ErrorBox error={loadError} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!isNew && !original) return <Loading label={t('Carregando o desafio…')} />;

  return (
    <>
      <div className="challenge-head">
        <div className="challenge-head__copy">
          <Link to="/admin/desafios" className="small">
            {t('← Desafios')}
          </Link>
          <h1 className="page-title page-title--sm">{isNew ? t('Novo desafio') : original.title}</h1>
          {!isNew && (
            <div className="row-gap row-gap--sm small muted">
              <StatusPill status={original.status} />
              <span>
                {original._count.submissions} {original._count.submissions === 1 ? t('envio') : t('envios')} ·{' '}
                {original._count.dailies > 0 ? t('já escalado no calendário') : t('nunca escalado')}
              </span>
            </div>
          )}
        </div>
        {!isNew && (
          <div className="row-gap row-gap--sm">
            {original.status !== 'PUBLISHED' && (
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={action.busy || dirty}
                title={dirty ? t('Salve as alterações antes de publicar.') : undefined}
                onClick={() => changeStatus('publish', t('Desafio publicado: já pode cair no diário.'))}
              >
                {t('Publicar')}
              </button>
            )}
            {original.status !== 'ARCHIVED' && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={action.busy}
                onClick={() => changeStatus('archive', t('Desafio arquivado: não cai mais no diário.'))}
              >
                {t('Arquivar')}
              </button>
            )}
            <ConfirmButton confirmLabel="Excluir de vez" onConfirm={remove} busy={action.busy}>
              {t('Excluir…')}
            </ConfirmButton>
          </div>
        )}
      </div>
      <FormMessage error={action.error} ok={action.ok} />

      <form className="stack" onSubmit={handleSubmit}>
        <section className="card account-card">
          <h2>{t('Enunciado')}</h2>
          <TextField label={t('Título')} value={form.title} onChange={set('title')} maxLength={160} required />
          <label className="field">
            <span className="field__label">{t('Contexto')}</span>
            <textarea
              className="input textarea"
              rows={3}
              value={form.context}
              onChange={set('context')}
              maxLength={2000}
              required
            />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field__label">{t('Formato')}</span>
              <select className="select" value={form.format} onChange={set('format')}>
                {FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {t(f.label)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">{t('Dificuldade (1 a 5)')}</span>
              <select className="select" value={form.difficulty} onChange={set('difficulty')}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              label={t('Arquivo')}
              value={form.fileName}
              onChange={set('fileName')}
              maxLength={80}
              placeholder={t('notas.py')}
              required
            />
            <label className="field">
              <span className="field__label">{t('Origem')}</span>
              <select className="select" value={form.origin} onChange={set('origin')}>
                {ORIGINS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {t(o.label)}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              label={t('Fonte (opcional)')}
              value={form.source}
              onChange={set('source')}
              maxLength={40}
              placeholder={t('codenet')}
            />
            <TextField
              label={t('ID na fonte (opcional)')}
              value={form.sourceId}
              onChange={set('sourceId')}
              maxLength={80}
            />
          </div>
        </section>

        <section className="card account-card">
          <h2>{t('Código')}</h2>
          {used && (
            <div className="tip">
              {t('Este desafio já recebeu revisões: o código e o gabarito não podem mais mudar.')}
            </div>
          )}
          <div className="form-grid form-grid--2">
            <label className="field">
              <span className="field__label">{t('Código com problemas (o que o jogador revisa)')}</span>
              <textarea
                className="input textarea textarea--code"
                rows={14}
                value={form.code}
                onChange={set('code')}
                spellCheck={false}
                disabled={used}
                required
              />
            </label>
            <label className="field">
              <span className="field__label">{t('Versão limpa (mostrada na correção)')}</span>
              <textarea
                className="input textarea textarea--code"
                rows={14}
                value={form.cleanCode}
                onChange={set('cleanCode')}
                spellCheck={false}
                disabled={used}
                required
              />
            </label>
          </div>
        </section>

        <section className="card account-card">
          <div className="panel__head">
            <h2>{t('Gabarito')}</h2>
            <span className="small muted">
              {t('{n} de {min} a {max} itens', { n: answers.length, min: MIN_ANSWERS, max: MAX_ANSWERS })}
            </span>
          </div>
          <div className="split">
            <div className="split__main">
              {answers.map((a, i) => (
                <fieldset key={i} className="answer" disabled={used}>
                  <legend className="sr-only">{t('Item {n} do gabarito', { n: i + 1 })}</legend>
                  <div className="answer__head">
                    <span className="line-badge">#{i + 1}</span>
                    <span className="mark-card__snippet mono">
                      {a.line && codeLines(form.code)[Number(a.line) - 1]?.trim()}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t('Remover item {n}', { n: i + 1 })}
                      disabled={answers.length <= MIN_ANSWERS}
                      onClick={() => setAnswers((list) => list.filter((_, j) => j !== i))}
                    >
                      <CloseIcon />
                    </button>
                  </div>
                  <div className="form-grid">
                    <TextField
                      label={t('Linha')}
                      type="number"
                      min={1}
                      value={a.line}
                      onChange={(e) => setAnswer(i, 'line', e.target.value)}
                      required
                    />
                    <label className="field">
                      <span className="field__label">{t('Categoria')}</span>
                      <select
                        className="select"
                        value={a.category}
                        onChange={(e) => setAnswer(i, 'category', e.target.value)}
                        required
                      >
                        <option value="">{t('Escolha…')}</option>
                        {CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {categoryLabel(c.id)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <TextField
                      label={t('Regra')}
                      value={a.rule}
                      onChange={(e) => setAnswer(i, 'rule', e.target.value)}
                      maxLength={120}
                      placeholder={t('ruff:E712')}
                      required
                    />
                  </div>
                  <label className="field">
                    <span className="field__label">{t('Explicação')}</span>
                    <textarea
                      className="input textarea"
                      rows={2}
                      value={a.explanation}
                      onChange={(e) => setAnswer(i, 'explanation', e.target.value)}
                      maxLength={1000}
                      required
                    />
                  </label>
                </fieldset>
              ))}
              {!used && answers.length < MAX_ANSWERS && (
                <div>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => setAnswers((list) => [...list, { ...EMPTY_ANSWER }])}
                  >
                    {t('Adicionar item')}
                  </button>
                </div>
              )}
            </div>
            <div className="split__side">
              {form.code ? (
                <CodePreview code={form.code} marked={marked} />
              ) : (
                <div className="card card--dashed empty small">{t('Cole o código para ver as linhas.')}</div>
              )}
            </div>
          </div>
        </section>

        <div className="save-bar">
          <FormMessage error={save.error} ok={save.ok} />
          <div className="row-gap row-gap--sm">
            <button type="submit" className="btn btn--primary" disabled={save.busy}>
              {save.busy ? t('Salvando…') : isNew ? t('Criar rascunho') : t('Salvar alterações')}
            </button>
            {!isNew && dirty && <span className="small muted">{t('Há alterações não salvas.')}</span>}
          </div>
        </div>
      </form>
    </>
  );
}
