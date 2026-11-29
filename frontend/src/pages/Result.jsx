import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FocusHeader, StreakPill } from '../components/AppHeader.jsx';
import CodeText from '../components/CodeText.jsx';
import { TrendIcon } from '../components/Icons.jsx';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { categoryLabel } from '../data/categories.js';
import { POINTS, codeLines, formatDay, formatPoints, joinPt } from '../lib/format.js';
import { useApi } from '../lib/useApi.js';
import { usePreferences } from '../state/PreferencesContext.jsx';
import { useStats } from '../state/StatsContext.jsx';
import { locale, translate, useT } from '../i18n/index.jsx';

// Status das linhas vindos da API (HIT/WRONG/MISSED) → classes do CSS.
const STATUS = {
  HIT: { cls: 'hit', icon: '✓', label: 'Acertou' },
  WRONG: { cls: 'wrong', icon: '✕', label: 'Marcação errada' },
  MISSED: { cls: 'missed', icon: '?', label: 'Deixou passar' },
};

// As explicações do gabarito usam `crases` para trechos de código.
function withInlineCode(text) {
  return text.split(/`([^`]+)`/).map((part, i) =>
    i % 2 ? (
      <code key={i} className="explain__code">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

// info: item de result.lines ({ line, status, markedCategory, correctCategory, rule, explanation })
function Explanation({ info }) {
  const t = useT();
  if (info.status === 'WRONG' && !info.correctCategory) {
    return (
      <div className="explain">{t('Esta linha não tinha problema. Marcações fora do gabarito custam pontos.')}</div>
    );
  }
  return (
    <div className="explain">
      {info.status === 'WRONG' && (
        <>
          {t('Esta linha tinha um problema, mas era')} <b>{categoryLabel(info.correctCategory).toLowerCase()}</b>.{' '}
        </>
      )}
      {info.explanation && withInlineCode(info.explanation)}
      {info.rule && <span className="explain__rule"> · {info.rule}</span>}
    </div>
  );
}

function tagText(info) {
  if (info.status === 'HIT') return `${categoryLabel(info.markedCategory).toLowerCase()} · ${formatPoints(POINTS.hit)}`;
  if (info.status === 'MISSED') return `${categoryLabel(info.correctCategory).toLowerCase()} · ${translate('passou')}`;
  return `${categoryLabel(info.markedCategory).toLowerCase()} · ${formatPoints(POINTS.wrong)}`;
}

function insightText(result) {
  const missed = result.lines.filter((l) => l.status === 'MISSED');
  if (missed.length > 0) {
    const names = [...new Set(missed.map((l) => categoryLabel(l.correctCategory).toLowerCase()))];
    return translate('Fique de olho em {names}: foi o que passou batido desta vez.', { names: joinPt(names) });
  }
  if (result.wrong > 0)
    return translate('Você achou tudo. Agora é diminuir os chutes: cada marcação errada custa pontos.');
  return translate('Revisão perfeita: todos os problemas encontrados, sem nenhum chute.');
}

export default function Result() {
  const t = useT();
  const { id } = useParams();
  const result = useApi(`/challenges/${encodeURIComponent(id)}/result`);
  const daily = useApi('/daily');

  // As explicações vêm do servidor já no idioma escolhido: ao trocar de idioma, busca a correção de novo.
  const { language } = usePreferences();
  const lastLanguage = useRef(language);
  const { reload } = result;
  useEffect(() => {
    if (lastLanguage.current === language) return;
    lastLanguage.current = language;
    reload();
  }, [language, reload]);

  if (result.loading || result.error) {
    return (
      <div className="shell">
        <FocusHeader title={t('Correção')} right={<StreakPill />} />
        <main className="container page page--tight">
          {result.loading ? (
            <Loading label={t('Carregando a correção…')} />
          ) : (
            <>
              <ErrorBox error={result.error} onRetry={result.reload} backTo="/hoje" />
              {result.error.status === 404 && (
                <div>
                  <Link to={`/desafio/${id}`} className="small strong">
                    {t('Ir para o desafio')}
                  </Link>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    );
  }

  return <ResultView result={result.data} daily={daily.data} />;
}

function ResultView({ result, daily }) {
  const t = useT();
  const { data: stats } = useStats();
  const [view, setView] = useState('review');

  const byLine = new Map(result.lines.map((l) => [l.line, l]));
  const shownCode = view === 'review' ? result.code : result.cleanCode;
  const total = daily?.challenges.length;
  const position = daily?.challenges.find((c) => c.id === result.challengeId)?.position;
  const next = daily?.challenges.find((c) => c.state === 'AVAILABLE');

  return (
    <div className="shell">
      <FocusHeader
        title={
          position && total
            ? t('Correção · desafio {n} de {total}', { n: position, total })
            : `${t('Correção')} · ${formatDay(result.date)}`
        }
        right={<StreakPill />}
      />

      <main className="container page page--tight">
        <div>
          <div className="eyebrow">{result.title}</div>
          <h1 className="page-title page-title--sm">
            {t('Você encontrou {hits} de {total} problemas', { hits: result.hits, total: result.total })}
          </h1>
        </div>

        <div className="split">
          <section className="code split__main split__main--flat">
            <div className="code__bar">
              <span className="mono">
                {view === 'review' ? (result.fileName ?? t('sua revisão')) : t('versão limpa')}
              </span>
              <div className="segmented segmented--dark" role="group" aria-label={t('Visualização')}>
                <button type="button" aria-pressed={view === 'review'} onClick={() => setView('review')}>
                  {t('Sua revisão')}
                </button>
                <button type="button" aria-pressed={view === 'clean'} onClick={() => setView('clean')}>
                  {t('Versão limpa')}
                </button>
              </div>
            </div>
            <div className="code__body code__body--scroll">
              {codeLines(shownCode).map((text, i) => {
                const line = i + 1;
                const info = view === 'review' ? byLine.get(line) : null;
                const st = info && STATUS[info.status];
                return (
                  <Fragment key={line}>
                    <div className={`code-row code-row--result${st ? ` code-row--${st.cls}` : ''}`}>
                      {st ? (
                        <span className={`status status--${st.cls}`} aria-label={t(st.label)}>
                          {st.icon}
                        </span>
                      ) : (
                        <span className="status status--none" />
                      )}
                      <span className="code-row__no">{line}</span>
                      <CodeText line={text} />
                      {st && <span className={`tag tag--${st.cls}`}>{tagText(info)}</span>}
                    </div>
                    {info && <Explanation info={info} />}
                  </Fragment>
                );
              })}
            </div>
          </section>

          <aside className="split__side split__side--tight">
            <section className="card card--feature score-card">
              <div className="eyebrow">{t('Pontuação')}</div>
              <div className="score-card__value">{formatPoints(result.points)}</div>
              {stats && (
                <div className="small muted">
                  {t('Total: {n} pts', { n: stats.totalPoints.toLocaleString(locale()) })}
                </div>
              )}
              <div className="score-card__rows">
                <div className="score-row">
                  <span className="legend legend--hit">✓</span>
                  <span>
                    {result.hits} {result.hits === 1 ? t('acerto') : t('acertos')}
                  </span>
                  <span className="mono strong text-ok">{formatPoints(result.hits * POINTS.hit)}</span>
                </div>
                <div className="score-row">
                  <span className="legend legend--wrong">✕</span>
                  <span>
                    {result.wrong} {result.wrong === 1 ? t('marcação errada') : t('marcações erradas')}
                  </span>
                  <span className="mono strong text-bad">{formatPoints(result.wrong * POINTS.wrong)}</span>
                </div>
                <div className="score-row">
                  <span className="legend legend--missed">?</span>
                  <span>
                    {result.missed} {t('deixou passar')}
                  </span>
                  <span className="mono strong muted">0</span>
                </div>
              </div>
            </section>

            <section className="card insight">
              <span className="text-blue">
                <TrendIcon />
              </span>
              <div className="small text-2">{insightText(result)}</div>
            </section>

            {next ? (
              <Link className="btn btn--primary btn--lg btn--block" to={`/desafio/${next.id}`}>
                {t('Próximo desafio ({n} de {total}) →', { n: next.position, total })}
              </Link>
            ) : (
              <Link className="btn btn--primary btn--lg btn--block" to="/metricas">
                {t('Ver sua evolução →')}
              </Link>
            )}
            <Link className="btn btn--secondary btn--block" to="/hoje">
              {t('Voltar ao painel')}
            </Link>
          </aside>
        </div>
      </main>
    </div>
  );
}
