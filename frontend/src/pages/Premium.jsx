import { useState } from 'react';
import AppHeader from '../components/AppHeader.jsx';
import { CheckIcon, DownloadIcon, StarIcon } from '../components/Icons.jsx';
import { FormMessage } from '../components/Status.jsx';
import { downloadFile } from '../lib/api.js';
import { useFormStatus } from '../lib/useFormStatus.js';
import { usePreferences } from '../state/PreferencesContext.jsx';
import { locale, useT } from '../i18n/index.jsx';

// Preços de exemplo: a cobrança é simulada, nenhum pagamento real acontece.
const PLANS = [
  { id: 'MONTHLY', name: 'Mensal', price: 'R$ 14,90', per: '/mês', note: 'Cancele quando quiser.' },
  { id: 'YEARLY', name: 'Anual', price: 'R$ 119,90', per: '/ano', note: 'Equivale a R$ 9,99 por mês.', featured: true },
];

const PERKS = [
  {
    icon: <DownloadIcon size={18} />,
    title: 'Histórico em CSV',
    text: 'Baixe todos os seus desafios, acertos e pontos para analisar numa planilha.',
  },
  { icon: <StarIcon size={18} />, title: 'Selo Premium', text: 'Um selo ao lado do seu nome em todas as telas.' },
  {
    icon: <CheckIcon size={18} />,
    title: '+2 desafios por dia',
    text: 'Dois desafios extras todo dia, depois dos desafios do dia. Eles liberam quando você termina os outros.',
  },
];

function formatSince(iso) {
  return iso ? new Date(iso).toLocaleDateString(locale()) : '';
}

export default function Premium() {
  const t = useT();
  const { premium, subscribe, cancel } = usePreferences();
  const plan = useFormStatus();
  const exportCsv = useFormStatus();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [pending, setPending] = useState(null);

  async function choose(id) {
    setPending(id);
    await plan.run(() => subscribe(id), premium.active ? t('Plano alterado.') : t('Plano Premium ativado. Obrigado!'));
    setPending(null);
  }

  async function doCancel() {
    const ok = await plan.run(cancel, t('Plano cancelado.'));
    if (ok) setConfirmingCancel(false);
  }

  return (
    <div className="shell">
      <AppHeader />
      <main className="container page premium">
        <section className="card card--feature premium-hero">
          <span className="badge-premium" style={{ alignSelf: 'flex-start' }}>
            <StarIcon size={12} />
            Premium
          </span>
          <h1>{t('RevCode Premium')}</h1>
          <p className="text-2">
            {t(
              'O treino diário continua grátis. O Premium acrescenta ferramentas para quem quer acompanhar a própria evolução de perto.',
            )}
          </p>
          {premium.active && (
            <p className="strong text-ok">
              {t('Você é Premium desde {date} · plano {plan}.', {
                date: formatSince(premium.since),
                plan: premium.plan === 'YEARLY' ? t('anual') : t('mensal'),
              })}
            </p>
          )}
        </section>

        <ul className="perks">
          {PERKS.map((p) => (
            <li key={p.title} className={p.soon ? 'perks--soon' : undefined}>
              <span className="perks__icon">{p.icon}</span>
              <div>
                <strong>
                  {t(p.title)}
                  {p.soon && (
                    <span className="pill" style={{ marginLeft: 8 }}>
                      {t('Em breve')}
                    </span>
                  )}
                </strong>
                <span className="small">{t(p.text)}</span>
              </div>
            </li>
          ))}
        </ul>

        {premium.active && (
          <section className="card account-card">
            <h2>{t('Seus benefícios')}</h2>
            <div className="row-gap">
              <button
                type="button"
                className="btn btn--primary"
                disabled={exportCsv.busy}
                onClick={() =>
                  exportCsv.run(
                    () => downloadFile('/me/history/export', 'revcode-historico.csv'),
                    t('Download iniciado.'),
                  )
                }
              >
                <DownloadIcon />
                {exportCsv.busy ? t('Gerando…') : t('Exportar histórico (CSV)')}
              </button>
            </div>
            <FormMessage error={exportCsv.error} ok={exportCsv.ok} />
          </section>
        )}

        <section className="stack" aria-label={t('Planos')}>
          <h2>{premium.active ? t('Seu plano') : t('Escolha um plano')}</h2>
          <div className="plan-grid">
            {PLANS.map((p) => {
              const current = premium.active && premium.plan === p.id;
              return (
                <article
                  key={p.id}
                  className={`card plan-card${p.featured ? ' plan-card--featured' : ''}${current ? ' plan-card--current' : ''}`}
                >
                  <div className="plan-card__head">
                    <h3>{t(p.name)}</h3>
                    {current && <span className="pill pill--published">{t('Seu plano')}</span>}
                    {!current && p.featured && <span className="pill pill--yellow">{t('Melhor preço')}</span>}
                  </div>
                  <div className="plan-card__price">
                    <span className="plan-card__value">{t(p.price)}</span>
                    <span className="muted">{t(p.per)}</span>
                  </div>
                  <p className="small muted">{t(p.note)}</p>
                  <button
                    type="button"
                    className={`btn ${current ? 'btn--secondary' : 'btn--primary'}`}
                    disabled={current || plan.busy}
                    onClick={() => choose(p.id)}
                  >
                    {current
                      ? t('Plano atual')
                      : pending === p.id && plan.busy
                        ? t('Processando…')
                        : premium.active
                          ? t('Trocar para este')
                          : t('Assinar')}
                  </button>
                </article>
              );
            })}
          </div>
          <FormMessage error={plan.error} ok={plan.ok} />
          <p className="sim-note">
            {t('Cobrança simulada: nenhum pagamento real é feito nem pedimos dados de cartão. Os preços são exemplos.')}
          </p>
        </section>

        {premium.active && (
          <section className="card account-card account-card--danger">
            <h2>{t('Cancelar plano')}</h2>
            <p className="small text-2">
              {t('Você perde o selo e a exportação do histórico. Dá para assinar de novo quando quiser.')}
            </p>
            {!confirmingCancel ? (
              <div>
                <button type="button" className="btn btn--secondary" onClick={() => setConfirmingCancel(true)}>
                  {t('Cancelar meu plano…')}
                </button>
              </div>
            ) : (
              <div className="row-gap row-gap--sm">
                <button type="button" className="btn btn--danger" disabled={plan.busy} onClick={doCancel}>
                  {plan.busy ? t('Cancelando…') : t('Confirmar cancelamento')}
                </button>
                <button type="button" className="btn btn--secondary" onClick={() => setConfirmingCancel(false)}>
                  {t('Manter o plano')}
                </button>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
