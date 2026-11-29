import { Link } from 'react-router-dom';
import { ErrorBox, Loading } from '../../components/Status.jsx';
import { DAILY_SIZE } from '../../lib/admin.js';
import { useApi } from '../../lib/useApi.js';
import { useT } from '../../i18n/index.jsx';

// Abaixo disso o estoque de desafios aparece como alerta.
const LOW_STOCK_DAYS = 7;

function Kpi({ label, value, hint }) {
  return (
    <div className="card kpi">
      <div className="eyebrow">{label}</div>
      <div className="kpi__value">{value}</div>
      {hint && <div className="small muted">{hint}</div>}
    </div>
  );
}

function Stock({ days, unused }) {
  const t = useT();
  const low = days < LOW_STOCK_DAYS;
  return (
    <section className={`card panel stock${low ? ' stock--low' : ''}`} aria-live="polite">
      <div className="panel__head">
        <h2 className="panel__title">{t('Estoque do desafio diário')}</h2>
        {low && <span className="pill pill--alert">{days === 0 ? t('Acabou') : t('Acabando')}</span>}
      </div>
      <div className="big-stat">
        <span className="big-stat__value">{days}</span>
        <span className="text-2">{days === 1 ? t('dia de desafios') : t('dias de desafios')}</span>
      </div>
      <p className="small text-2">
        {unused === 1
          ? t('{n} desafio publicado ainda não caiu em nenhum dia ({size} por dia).', { n: unused, size: DAILY_SIZE })
          : t('{n} desafios publicados ainda não caíram em nenhum dia ({size} por dia).', {
              n: unused,
              size: DAILY_SIZE,
            })}
        {low &&
          ` ${
            days === 0
              ? t('Sem estoque, os próximos dias ficam sem desafio: publique mais agora.')
              : t('Publique mais desafios para não deixar os jogadores sem o diário.')
          }`}
      </p>
      <div className="row-gap row-gap--sm">
        <Link className="btn btn--primary btn--sm" to="/admin/desafios/novo">
          {t('Novo desafio')}
        </Link>
        <Link className="btn btn--secondary btn--sm" to="/admin/desafios/importar">
          {t('Importar lote')}
        </Link>
        <Link className="btn btn--secondary btn--sm" to="/admin/desafios?status=DRAFT">
          {t('Ver rascunhos')}
        </Link>
      </div>
    </section>
  );
}

export default function Overview() {
  const t = useT();
  const { data, error, loading, reload } = useApi('/admin/overview');

  if (loading && !data) return <Loading label={t('Carregando os números…')} />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const { challenges } = data;
  return (
    <>
      <h1 className="page-title">{t('Painel')}</h1>
      <Stock days={data.daysOfStock} unused={data.unusedPublished} />
      <div className="kpis">
        <Kpi
          label={t('Usuários')}
          value={data.users}
          hint={data.admins === 1 ? t('{n} admin', { n: data.admins }) : t('{n} admins', { n: data.admins })}
        />
        <Kpi label={t('Envios')} value={data.submissions} hint={t('{n} hoje', { n: data.submissionsToday })} />
        <Kpi label={t('Publicados')} value={challenges.PUBLISHED} />
        <Kpi label={t('Rascunhos')} value={challenges.DRAFT} />
        <Kpi label={t('Arquivados')} value={challenges.ARCHIVED} />
      </div>
    </>
  );
}
