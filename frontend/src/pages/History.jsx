import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppHeader from '../components/AppHeader.jsx';
import HistoryTable from '../components/HistoryTable.jsx';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { api } from '../lib/api.js';
import { useT } from '../i18n/index.jsx';

const PAGE_SIZE = 20;

export default function History() {
  const t = useT();
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null); // nextCursor da última página; null = acabou
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [started, setStarted] = useState(false);

  // Busca a próxima página (ou a primeira, com after = null).
  const loadPage = useCallback(async (after) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (after) qs.set('cursor', after);
      const page = await api(`/me/history?${qs}`);
      setItems((prev) => (after ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
      setStarted(true);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPage(null);
  }, [loadPage]);

  return (
    <div className="shell">
      <AppHeader />
      <main className="container page">
        <h1 className="page-title">{t('Histórico')}</h1>
        {!started && loading && <Loading label={t('Carregando o histórico…')} />}
        {!started && error && <ErrorBox error={error} onRetry={() => loadPage(null)} />}
        {started && (
          <section className="card panel">
            {items.length === 0 ? (
              <div className="empty">
                {t('Você ainda não fez nenhum desafio.')} <Link to="/hoje">{t('Começar o de hoje')}</Link>
              </div>
            ) : (
              <HistoryTable items={items} />
            )}
            {error && <div className="small text-bad center">{error.message}</div>}
            {cursor && (
              <div className="load-more">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => loadPage(cursor)}
                  disabled={loading}
                >
                  {loading ? t('Carregando…') : t('Carregar mais')}
                </button>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
