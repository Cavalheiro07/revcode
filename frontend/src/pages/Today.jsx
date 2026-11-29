import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import AppHeader from '../components/AppHeader.jsx';
import { Sparkline } from '../components/Charts.jsx';
import { LockIcon, StarIcon } from '../components/Icons.jsx';
import HistoryList from '../components/HistoryList.jsx';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { categoryLabel } from '../data/categories.js';
import { formatLabel, formatPoints } from '../lib/format.js';
import { useApi } from '../lib/useApi.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useStats } from '../state/StatsContext.jsx';
import { currentLanguage, locale, useT } from '../i18n/index.jsx';

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEKDAYS_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// "2026-10-14" → "Terça-feira, 14 de outubro" (meio-dia para não cair no dia anterior por fuso).
function dayLabel(ymd) {
  const date = ymd ? new Date(`${ymd}T12:00:00`) : new Date();
  const s = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function ChallengeHero({ challenge, total }) {
  const t = useT();
  return (
    <section className="card card--feature hero-challenge">
      <div className="hero-challenge__copy">
        <div className="eyebrow">
          {challenge.bonus ? t('Bônus Premium') : t('Desafio de hoje')} ·{' '}
          {t('{n} de {total}', { n: challenge.position, total })}
        </div>
        <h2 className="hero-challenge__title">{challenge.title}</h2>
        <div className="row-gap row-gap--sm">
          <span className="pill">{t('Dificuldade {n} de 5', { n: challenge.difficulty })}</span>
          <span className="pill">{formatLabel(challenge.format)}</span>
          <span className="pill">{t('{n} linhas', { n: challenge.lineCount })}</span>
          <span className="pill pill--yellow">{t('{n} problemas escondidos', { n: challenge.problemCount })}</span>
        </div>
        <p className="text-2">{challenge.context}</p>
        <p className="text-2">
          {t('O código funciona e passa nos testes. Seu trabalho é achar o que atrapalha a leitura e a manutenção.')}
        </p>
        <div className="row-gap">
          <Link className="btn btn--primary btn--lg" to={`/desafio/${challenge.id}`}>
            {t('Começar desafio →')}
          </Link>
          <span className="muted small">{t('cerca de 5 min')}</span>
        </div>
      </div>
    </section>
  );
}

function DoneCard({ challenges }) {
  const t = useT();
  const todayPoints = challenges.reduce((s, c) => s + (c.points ?? 0), 0);
  return (
    <section className="card card--feature done-card">
      <div className="eyebrow">{t('Desafios de hoje')}</div>
      <h2 className="hero-challenge__title">{t('Tudo feito por hoje')}</h2>
      <p className="text-2">
        {t('Você fez {n} pontos hoje. Volte amanhã para manter a sequência.', { n: formatPoints(todayPoints) })}
      </p>
      <div className="row-gap">
        {challenges.map((c) => (
          <Link key={c.id} className="btn btn--secondary" to={`/desafio/${c.id}/resultado`}>
            {t('Ver correção {n}', { n: c.position })}
          </Link>
        ))}
      </div>
    </section>
  );
}

function EmptyDay() {
  const t = useT();
  return (
    <section className="card card--dashed done-card">
      <div className="eyebrow">{t('Desafios de hoje')}</div>
      <h2 className="hero-challenge__title">{t('Nenhum desafio hoje')}</h2>
      <p className="text-2">
        {t('Ainda não tem desafio novo para hoje. Aproveite para rever as correções no histórico e volte amanhã.')}
      </p>
    </section>
  );
}

function DailySection() {
  const t = useT();
  const daily = useApi('/daily');
  if (daily.loading) return <Loading label={t('Carregando os desafios de hoje…')} />;
  if (daily.error) return <ErrorBox error={daily.error} onRetry={daily.reload} />;

  const { challenges, bonusAvailable } = daily.data;
  if (challenges.length === 0) return <EmptyDay />;
  const next = challenges.find((c) => c.state === 'AVAILABLE');
  const locked = challenges.filter((c) => c.state === 'LOCKED');

  return (
    <>
      {next ? <ChallengeHero challenge={next} total={challenges.length} /> : <DoneCard challenges={challenges} />}
      {locked.map((c) => (
        <section key={c.id} className="card card--dashed locked">
          <div>
            <div className="eyebrow">
              {c.bonus ? t('Bônus Premium') : t('Desafio')}{' '}
              {t('{n} de {total}', { n: c.position, total: challenges.length })}
            </div>
            <div className="strong">{t('Libera quando você terminar o anterior')}</div>
          </div>
          <span className="muted" aria-label={t('Bloqueado')}>
            <LockIcon />
          </span>
        </section>
      ))}
      {bonusAvailable > 0 && (
        <section className="card card--dashed locked">
          <div>
            <div className="eyebrow">{t('Premium')}</div>
            <div className="strong">
              {bonusAvailable === 1
                ? t('Faça {n} desafio extra por dia com o Premium', { n: bonusAvailable })
                : t('Faça {n} desafios extras por dia com o Premium', { n: bonusAvailable })}
            </div>
          </div>
          <Link to="/premium" className="btn btn--secondary btn--sm">
            <StarIcon size={13} />
            {t('Conhecer')}
          </Link>
        </section>
      )}
    </>
  );
}

function RecentHistory() {
  const t = useT();
  const history = useApi('/me/history?limit=4');
  return (
    <section className="card list-card">
      <div className="list-card__head">
        <h3>{t('Últimos desafios')}</h3>
        <Link to="/historico" className="small strong">
          {t('Ver histórico')}
        </Link>
      </div>
      {history.loading && <div className="empty-note">{t('Carregando…')}</div>}
      {history.error && <div className="empty-note text-bad">{history.error.message}</div>}
      {history.data && history.data.items.length === 0 && (
        <div className="empty-note">{t('Você ainda não fez nenhum desafio. O primeiro está logo acima.')}</div>
      )}
      {history.data && <HistoryList items={history.data.items} />}
    </section>
  );
}

function StatsAside() {
  const t = useT();
  const { data: stats, error, loading, reload } = useStats();
  if (loading && !stats) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const last7 = stats.activity.slice(-7);
  const playedToday = last7[6].count > 0;
  const precision = stats.weeklyPrecision.map((w) => w.precision).filter((p) => p !== null);
  const weakest = stats.byCategory[0];

  return (
    <>
      <section className="card side-card">
        <div className="eyebrow">{t('Streak')}</div>
        <div className="big-stat">
          <span className="big-stat__value">{stats.streak}</span>
          <span className="muted">{stats.streak === 1 ? t('dia seguido') : t('dias seguidos')}</span>
        </div>
        <div className="week">
          {last7.map((d, i) => {
            const isToday = i === 6;
            const done = d.count > 0;
            const weekday = new Date(`${d.date}T12:00:00`).getDay();
            return (
              <span
                key={d.date}
                className={`week__day${done ? ' week__day--done' : ''}${isToday && !done ? ' week__day--today' : ''}`}
              >
                {(currentLanguage() === 'en' ? WEEKDAYS_EN : WEEKDAYS)[weekday]}
              </span>
            );
          })}
        </div>
        <div className="small muted">
          {playedToday
            ? t('Sequência garantida hoje. Seu recorde é {n}.', { n: stats.bestStreak })
            : t('Faça o desafio de hoje para chegar a {next}. Seu recorde é {n}.', {
                next: stats.streak + 1,
                n: stats.bestStreak,
              })}
        </div>
      </section>

      <section className="card side-card">
        <div className="eyebrow">{t('Pontuação total')}</div>
        <div className="big-stat big-stat--between">
          <span className="big-stat__value big-stat__value--md">{stats.totalPoints.toLocaleString(locale())}</span>
          <span className="small strong text-ok">{t('{n} esta semana', { n: formatPoints(stats.weekPoints) })}</span>
        </div>
        {precision.length >= 2 ? (
          <>
            <Sparkline values={precision} label={t('Precisão nas últimas semanas')} />
            <div className="xsmall muted">{t('precisão nas últimas 12 semanas')}</div>
          </>
        ) : (
          <div className="xsmall muted">{t('A curva de precisão aparece depois de duas semanas com desafios.')}</div>
        )}
      </section>

      <section className="card side-card">
        <div className="eyebrow">{t('Para treinar')}</div>
        {weakest ? (
          <>
            <div className="side-card__title">{categoryLabel(weakest.category)}</div>
            <div className="meter">
              <div style={{ width: `${weakest.pct}%` }} />
            </div>
            <div className="small muted">
              {weakest.pct === 100
                ? t('Você encontrou todos até agora. Continue assim.')
                : t('Você encontra {n}% deles. É a sua categoria mais fraca.', { n: weakest.pct })}
            </div>
          </>
        ) : (
          <div className="small muted">{t('Faça o primeiro desafio para descobrir sua categoria mais fraca.')}</div>
        )}
      </section>
    </>
  );
}

export default function Today() {
  const t = useT();
  const { user } = useAuth();
  const { reload } = useStats();

  // Ao voltar para o painel, atualiza streak e pontos.
  useEffect(() => {
    reload();
  }, [reload]);

  return (
    <div className="shell">
      <AppHeader />
      <main className="container page">
        <div>
          <div className="eyebrow">{dayLabel()}</div>
          <h1 className="page-title">{t('Olá, {name}', { name: user.name.split(' ')[0] })}</h1>
        </div>

        <div className="split">
          <div className="split__main">
            <DailySection />
            <RecentHistory />
          </div>
          <aside className="split__side">
            <StatsAside />
          </aside>
        </div>
      </main>
    </div>
  );
}
