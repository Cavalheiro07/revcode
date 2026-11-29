import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { FocusHeader, StreakPill } from '../components/AppHeader.jsx';
import CodeText from '../components/CodeText.jsx';
import { CloseIcon } from '../components/Icons.jsx';
import { ErrorBox, FormMessage, Loading } from '../components/Status.jsx';
import { CATEGORIES, categoryLabel } from '../data/categories.js';
import { api } from '../lib/api.js';
import { POINTS, codeLines } from '../lib/format.js';
import { useApi } from '../lib/useApi.js';
import { useStats } from '../state/StatsContext.jsx';
import { useT } from '../i18n/index.jsx';

function useElapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// Página de um desafio: busca o código (sem gabarito) e a posição dele no dia.
export default function Challenge() {
  const t = useT();
  const { id } = useParams();
  const challenge = useApi(`/challenges/${encodeURIComponent(id)}`);
  const daily = useApi('/daily');

  let body;
  if (challenge.loading) body = <Loading label={t('Carregando o desafio…')} />;
  else if (challenge.error?.code === 'CHALLENGE_LOCKED') {
    body = (
      <section className="card card--dashed done-card">
        <div className="eyebrow">{t('Desafio bloqueado')}</div>
        <h1 className="page-title page-title--sm">{t('Termine o desafio anterior primeiro')}</h1>
        <p className="text-2">{challenge.error.message}</p>
        <div className="row-gap">
          <Link className="btn btn--primary" to="/hoje">
            {t('Voltar ao painel')}
          </Link>
        </div>
      </section>
    );
  } else if (challenge.error) body = <ErrorBox error={challenge.error} onRetry={challenge.reload} backTo="/hoje" />;
  else if (challenge.data.state === 'DONE') return <Navigate to={`/desafio/${id}/resultado`} replace />;
  else return <Review key={challenge.data.id} challenge={challenge.data} daily={daily.data} />;

  return (
    <div className="shell">
      <FocusHeader title={t('Desafio')} right={<StreakPill />} />
      <main className="container page page--tight">{body}</main>
    </div>
  );
}

function Review({ challenge, daily }) {
  const t = useT();
  const navigate = useNavigate();
  const elapsed = useElapsed();
  const { reload: reloadStats } = useStats();

  // marks: [{ line, category }] na ordem em que foram clicadas
  const [marks, setMarks] = useState([]);
  const [active, setActive] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const lines = useMemo(() => codeLines(challenge.code), [challenge.code]);
  const total = daily?.challenges.length;
  const position = daily?.challenges.find((c) => c.id === challenge.id)?.position;

  const byLine = new Map(marks.map((m) => [m.line, m]));
  const sorted = [...marks].sort((a, b) => a.line - b.line);
  const pending = marks.filter((m) => !m.category).length;
  const ready = marks.length > 0 && pending === 0 && !sending;

  function toggleLine(line) {
    if (!byLine.has(line)) setMarks((ms) => [...ms, { line, category: '' }]);
    setActive(line);
  }

  function setCategory(line, category) {
    setMarks((ms) => ms.map((m) => (m.line === line ? { ...m, category } : m)));
    setActive(line);
  }

  function removeMark(line) {
    setMarks((ms) => ms.filter((m) => m.line !== line));
    setActive((a) => (a === line ? null : a));
  }

  async function handleSubmit() {
    if (!ready) return;
    setSending(true);
    setError(null);
    try {
      await api(`/challenges/${encodeURIComponent(challenge.id)}/submissions`, {
        method: 'POST',
        body: { marks: marks.map(({ line, category }) => ({ line, category })) },
      });
      reloadStats();
      navigate(`/desafio/${challenge.id}/resultado`, { replace: true });
    } catch (err) {
      // já enviado (em outra aba, por exemplo): mostra a correção que existe
      if (err.code === 'ALREADY_SUBMITTED') {
        navigate(`/desafio/${challenge.id}/resultado`, { replace: true });
        return;
      }
      // 404 aqui quase sempre é o dia que virou com o desafio aberto: ele saiu da lista de hoje
      setError(
        err.status === 404
          ? t('Este desafio não está mais disponível: o dia virou. Volte ao painel para ver os desafios de hoje.')
          : err.message,
      );
      setSending(false);
    }
  }

  return (
    <div className="shell">
      <FocusHeader
        title={position && total ? t('Desafio {n} de {total}', { n: position, total }) : t('Desafio')}
        right={
          <>
            <span className="mono small muted" aria-label={t('Tempo')}>
              {elapsed}
            </span>
            <StreakPill />
          </>
        }
      >
        <span className="pill hide-sm">{t('Dificuldade {n} de 5', { n: challenge.difficulty })}</span>
      </FocusHeader>

      <main className="container page page--tight">
        <div className="challenge-head">
          <div className="challenge-head__copy">
            <h1 className="page-title page-title--sm">{challenge.title}</h1>
            <p className="text-2">
              {challenge.context} {t('O código funciona: procure o que atrapalha a leitura.')}
            </p>
          </div>
          <span className="pill pill--yellow">{t('{n} problemas escondidos', { n: challenge.problemCount })}</span>
        </div>

        <div className="split">
          <section className="code split__main split__main--flat">
            <div className="code__bar">
              <span className="mono">{challenge.fileName}</span>
              <span>{t('Clique numa linha para apontar um problema')}</span>
            </div>
            <div className="code__body code__body--scroll">
              {lines.map((text, i) => {
                const line = i + 1;
                const mark = byLine.get(line);
                const cls = ['code-line'];
                if (mark) cls.push('code-line--marked');
                if (mark && active === line) cls.push('code-line--active');
                return (
                  <button
                    key={line}
                    type="button"
                    className={cls.join(' ')}
                    onClick={() => toggleLine(line)}
                    aria-pressed={!!mark}
                    aria-label={`${t('Linha {n}', { n: line })}${mark ? `, ${t('marcada')}` : ''}: ${text.trim() || t('vazia')}`}
                  >
                    <span className="code-row__no">{line}</span>
                    <CodeText line={text} />
                    {mark && (
                      <span className={`tag ${mark.category ? 'tag--marker' : 'tag--pending'}`}>
                        {mark.category ? categoryLabel(mark.category) : t('escolha o motivo')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <aside className="split__side split__side--tight">
            <div className="card side-card">
              <div className="side-card__row">
                <span className="eyebrow">{t('Seus apontamentos')}</span>
                <span className="xsmall muted">
                  {t('acerto +{hit} · erro −{wrong}', { hit: POINTS.hit, wrong: Math.abs(POINTS.wrong) })}
                </span>
              </div>
              <div className="big-stat">
                <span className="big-stat__value big-stat__value--md">{marks.length}</span>
                <span className="muted">{marks.length === 1 ? t('linha apontada') : t('linhas apontadas')}</span>
              </div>
            </div>

            {marks.length === 0 && (
              <div className="card card--dashed empty">
                {t('Nenhuma linha marcada ainda. Clique numa linha do código que pareça ter um problema.')}
              </div>
            )}

            {sorted.map((m) => (
              <div key={m.line} className={`card mark-card${active === m.line ? ' mark-card--active' : ''}`}>
                <div className="mark-card__head">
                  <span className="line-badge">L{m.line}</span>
                  <span className="mark-card__snippet mono">{lines[m.line - 1].trim()}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => removeMark(m.line)}
                    aria-label={t('Remover linha {n}', { n: m.line })}
                  >
                    <CloseIcon />
                  </button>
                </div>
                <label className="field">
                  <span className="field__label">{t('Motivo')}</span>
                  <select
                    className="select"
                    value={m.category}
                    onChange={(e) => setCategory(m.line, e.target.value)}
                    onFocus={() => setActive(m.line)}
                    autoFocus={active === m.line && !m.category}
                  >
                    <option value="">{t('Escolha o motivo…')}</option>
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {categoryLabel(c.id)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ))}

            <FormMessage error={error} />
            <button
              type="button"
              className={`btn btn--lg btn--block ${ready ? 'btn--primary' : 'btn--disabled'}`}
              onClick={handleSubmit}
              disabled={!ready}
            >
              {sending ? t('Enviando…') : `${t('Enviar revisão')}${ready ? ' →' : ''}`}
            </button>
            {!ready && !sending && (
              <div className="xsmall muted center">
                {marks.length === 0
                  ? t('Aponte pelo menos uma linha.')
                  : pending === 1
                    ? t('Falta escolher o motivo de {n} linha.', { n: pending })
                    : t('Falta escolher o motivo de {n} linhas.', { n: pending })}
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
