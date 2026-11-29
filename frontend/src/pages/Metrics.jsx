import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppHeader from '../components/AppHeader.jsx';
import { ActivityHeatmap, PrecisionChart } from '../components/Charts.jsx';
import HistoryTable from '../components/HistoryTable.jsx';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { categoryLabel } from '../data/categories.js';
import { formatPoints, joinPt } from '../lib/format.js';
import { useApi } from '../lib/useApi.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useStats } from '../state/StatsContext.jsx';
import { locale, useT } from '../i18n/index.jsx';

const RANGES = [
  { id: '4', label: '4 semanas' },
  { id: '12', label: '12 semanas' },
];

function sinceLabel(iso) {
  return new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(new Date(iso));
}

function RecentTable() {
  const t = useT();
  const history = useApi('/me/history?limit=5');
  if (history.loading) return <div className="empty-note">{t('Carregando…')}</div>;
  if (history.error) return <div className="empty-note text-bad">{history.error.message}</div>;
  if (history.data.items.length === 0) return <div className="empty-note">{t('Nenhum desafio feito ainda.')}</div>;
  return <HistoryTable items={history.data.items} />;
}

export default function Metrics() {
  const t = useT();
  const { user } = useAuth();
  const { data: stats, error, loading, reload } = useStats();
  const [range, setRange] = useState('12');

  useEffect(() => {
    reload();
  }, [reload]);

  let content;
  if (loading && !stats) content = <Loading label={t('Carregando suas métricas…')} />;
  else if (error) content = <ErrorBox error={error} onRetry={reload} />;
  else {
    const values = stats.weeklyPrecision.slice(-Number(range)).map((w) => w.precision);
    const known = values.filter((v) => v !== null);
    const last = known[known.length - 1];
    const first = known[0];
    const allKnown = stats.weeklyPrecision.map((w) => w.precision).filter((v) => v !== null);
    const lastPrecision = allKnown[allKnown.length - 1];
    const weakNames = stats.byCategory.filter((c) => c.pct < 50).map((c) => categoryLabel(c.category).toLowerCase());
    const delta = known.length >= 2 ? last - first : null;

    content = (
      <>
        <div className="kpis">
          <div className="card kpi">
            <div className="eyebrow">{t('Pontos')}</div>
            <div className="kpi__value">{stats.totalPoints.toLocaleString(locale())}</div>
            <div className="xsmall strong text-ok">{t('{n} esta semana', { n: formatPoints(stats.weekPoints) })}</div>
          </div>
          <div className="card kpi">
            <div className="eyebrow">{t('Precisão')}</div>
            <div className="kpi__value">{lastPrecision === undefined ? '–' : `${lastPrecision}%`}</div>
            <div className="xsmall muted">
              {lastPrecision === undefined ? t('sem desafios nas últimas 12 semanas') : t('última semana com desafios')}
            </div>
          </div>
          <div className="card kpi">
            <div className="eyebrow">{t('Streak atual')}</div>
            <div className="kpi__value">
              {stats.streak} {stats.streak === 1 ? t('dia') : t('dias')}
            </div>
            <div className="xsmall muted">
              {t('recorde:')} {stats.bestStreak} {stats.bestStreak === 1 ? t('dia') : t('dias')}
            </div>
          </div>
          <div className="card kpi">
            <div className="eyebrow">{t('Desafios feitos')}</div>
            <div className="kpi__value">{stats.challengesDone}</div>
            <div className="xsmall muted">{t('desde {date}', { date: sinceLabel(user.createdAt) })}</div>
          </div>
        </div>

        <div className="split">
          <div className="split__main">
            <section className="card panel">
              <div className="panel__head">
                <h2 className="panel__title">{t('Precisão por semana')}</h2>
                <div className="segmented" role="group" aria-label={t('Período')}>
                  {RANGES.map((r) => (
                    <button key={r.id} type="button" aria-pressed={range === r.id} onClick={() => setRange(r.id)}>
                      {t(r.label)}
                    </button>
                  ))}
                </div>
              </div>
              {known.length === 0 ? (
                <div className="empty">{t('Sem desafios neste período. A curva aparece quando você jogar.')}</div>
              ) : (
                <>
                  <PrecisionChart values={values} />
                  {delta !== null && (
                    <div className={`xsmall strong ${delta >= 0 ? 'text-ok' : 'text-bad'}`}>
                      {delta >= 0 ? '+' : '−'}
                      {t('{n} pontos percentuais no período', { n: Math.abs(delta) })}
                    </div>
                  )}
                </>
              )}
            </section>

            <section className="card panel">
              <div className="panel__head">
                <h2 className="panel__title">{t('Atividade · últimas 15 semanas')}</h2>
                <div className="heat-legend xsmall muted">
                  {t('menos')}
                  <span style={{ background: 'var(--heat-0)' }} />
                  <span style={{ background: 'var(--heat-1)' }} />
                  <span style={{ background: 'var(--heat-2)' }} />
                  {t('2 desafios')}
                </div>
              </div>
              <ActivityHeatmap days={stats.activity} />
            </section>

            <section className="card panel">
              <div className="panel__head">
                <h2 className="panel__title">{t('Histórico')}</h2>
                <Link to="/historico" className="small strong">
                  {t('Ver tudo')}
                </Link>
              </div>
              <RecentTable />
            </section>
          </div>

          <aside className="card panel split__side split__side--card">
            <div>
              <h2 className="panel__title">{t('Quanto você encontra')}</h2>
              <div className="xsmall muted">
                {t('Problemas encontrados por categoria, do mais fraco ao mais forte')}
              </div>
            </div>
            {stats.byCategory.length === 0 && (
              <div className="empty-note">
                {t('Faça o primeiro desafio para ver quanto você encontra de cada categoria.')}
              </div>
            )}
            {stats.byCategory.map((c) => (
              <div key={c.category} className="bar" title={t('{found} de {total}', { found: c.found, total: c.total })}>
                <span>{categoryLabel(c.category)}</span>
                <div className="bar__track">
                  <div
                    className={c.pct < 50 ? 'bar__fill bar__fill--weak' : 'bar__fill'}
                    style={{ width: `${c.pct}%` }}
                  />
                </div>
                <span className="mono xsmall bar__pct">{c.pct}%</span>
              </div>
            ))}
            {weakNames.length > 0 && (
              <div className="tip">
                <b>{t('Dica:')}</b>{' '}
                {t('preste atenção em {names}: você encontra menos da metade deles.', { names: joinPt(weakNames) })}
              </div>
            )}
          </aside>
        </div>
      </>
    );
  }

  return (
    <div className="shell">
      <AppHeader />
      <main className="container page">
        <h1 className="page-title">{t('Sua evolução')}</h1>
        {content}
      </main>
    </div>
  );
}
