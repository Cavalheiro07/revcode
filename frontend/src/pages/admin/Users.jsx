import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Pager } from '../../components/admin/AdminUi.jsx';
import { ErrorBox, Loading } from '../../components/Status.jsx';
import { ROLES, formatDateTime, roleLabel, toQuery } from '../../lib/admin.js';
import { useApi } from '../../lib/useApi.js';
import { useT } from '../../i18n/index.jsx';

const PAGE_SIZE = 20;

export default function Users() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const filters = { q: params.get('q') ?? '', role: params.get('role') ?? '' };
  const page = Number(params.get('page')) || 1;
  const [q, setQ] = useState(filters.q);
  useEffect(() => setQ(filters.q), [filters.q]);

  const { data, error, loading, reload } = useApi(`/admin/users${toQuery({ ...filters, page, pageSize: PAGE_SIZE })}`);

  function update(changes) {
    const next = { ...filters, page: '', ...changes };
    setParams(toQuery(next.page === 1 ? { ...next, page: '' } : next), { replace: true });
  }

  return (
    <>
      <h1 className="page-title">{t('Usuários')}</h1>
      <section className="card panel">
        <form
          className="filters"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: q.trim() });
          }}
        >
          <label className="field filters__q">
            <span className="field__label">{t('Buscar por nome ou e-mail')}</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={254} />
          </label>
          <label className="field">
            <span className="field__label">{t('Papel')}</span>
            <select className="select" value={filters.role} onChange={(e) => update({ role: e.target.value })}>
              <option value="">{t('Todos')}</option>
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {t(r.label)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn--secondary">
            {t('Buscar')}
          </button>
        </form>

        {loading && !data && <Loading label={t('Carregando usuários…')} />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data &&
          (data.items.length === 0 ? (
            <div className="empty">{t('Ninguém encontrado.')}</div>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Nome')}</th>
                    <th>{t('E-mail')}</th>
                    <th>{t('Papel')}</th>
                    <th className="num">{t('Envios')}</th>
                    <th className="num">{t('Desde')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <Link className="strong" to={`/admin/usuarios/${u.id}`}>
                          {u.name}
                        </Link>
                      </td>
                      <td>{u.email}</td>
                      <td>
                        <span className={`pill${u.role === 'ADMIN' ? ' pill--yellow' : ''}`}>{roleLabel(u.role)}</span>
                      </td>
                      <td className="num">{u.submissionCount}</td>
                      <td className="num">{formatDateTime(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        {data && (
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => update({ page: p })} />
        )}
      </section>
    </>
  );
}
