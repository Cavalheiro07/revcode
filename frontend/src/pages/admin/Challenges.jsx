import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Pager, StatusPill } from '../../components/admin/AdminUi.jsx';
import { ErrorBox, Loading } from '../../components/Status.jsx';
import { FORMATS, ORIGINS, STATUSES, originLabel, toQuery } from '../../lib/admin.js';
import { formatLabel } from '../../lib/format.js';
import { useApi } from '../../lib/useApi.js';
import { useT } from '../../i18n/index.jsx';

const PAGE_SIZE = 20;
const FILTERS = ['q', 'status', 'format', 'origin', 'difficulty'];

function FilterSelect({ label, value, onChange, options }) {
  const t = useT();
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('Todos')}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {t(o.label)}
          </option>
        ))}
      </select>
    </label>
  );
}

const DIFFICULTIES = [1, 2, 3, 4, 5].map((n) => ({ id: String(n), label: String(n) }));

export default function Challenges() {
  const t = useT();
  // Os filtros ficam na URL: dá para voltar do editor sem perder a busca.
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? '']));
  const page = Number(params.get('page')) || 1;
  const [q, setQ] = useState(filters.q);
  useEffect(() => setQ(filters.q), [filters.q]);

  const { data, error, loading, reload } = useApi(
    `/admin/challenges${toQuery({ ...filters, page, pageSize: PAGE_SIZE })}`,
  );

  function update(changes) {
    const next = { ...filters, page: 1, ...changes };
    setParams(toQuery(next.page === 1 ? { ...next, page: '' } : next), { replace: true });
  }

  return (
    <>
      <div className="challenge-head">
        <h1 className="page-title">{t('Desafios')}</h1>
        <div className="row-gap row-gap--sm">
          <Link className="btn btn--secondary" to="/admin/ia">
            {t('Gerar com IA')}
          </Link>
          <Link className="btn btn--secondary" to="/admin/desafios/importar">
            {t('Importar JSON')}
          </Link>
          <Link className="btn btn--primary" to="/admin/desafios/novo">
            {t('Novo desafio')}
          </Link>
        </div>
      </div>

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
            <span className="field__label">{t('Buscar pelo título')}</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={160} />
          </label>
          <FilterSelect
            label={t('Situação')}
            value={filters.status}
            onChange={(v) => update({ status: v })}
            options={STATUSES}
          />
          <FilterSelect
            label={t('Formato')}
            value={filters.format}
            onChange={(v) => update({ format: v })}
            options={FORMATS}
          />
          <FilterSelect
            label={t('Origem')}
            value={filters.origin}
            onChange={(v) => update({ origin: v })}
            options={ORIGINS}
          />
          <FilterSelect
            label={t('Dificuldade')}
            value={filters.difficulty}
            onChange={(v) => update({ difficulty: v })}
            options={DIFFICULTIES}
          />
          <button type="submit" className="btn btn--secondary">
            {t('Buscar')}
          </button>
        </form>

        {loading && !data && <Loading label={t('Carregando desafios…')} />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data &&
          (data.items.length === 0 ? (
            <div className="empty">{t('Nenhum desafio com esses filtros.')}</div>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Título')}</th>
                    <th>{t('Situação')}</th>
                    <th>{t('Formato')}</th>
                    <th className="num">{t('Dif.')}</th>
                    <th>{t('Origem')}</th>
                    <th className="num">{t('Linhas')}</th>
                    <th className="num">{t('Gabarito')}</th>
                    <th className="num">{t('Envios')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link className="strong" to={`/admin/desafios/${c.id}`}>
                          {c.title}
                        </Link>
                        <div className="xsmall muted mono">{c.fileName}</div>
                      </td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                      <td>{formatLabel(c.format)}</td>
                      <td className="num">{c.difficulty}</td>
                      <td>{originLabel(c.origin)}</td>
                      <td className="num">{c.lineCount}</td>
                      <td className="num">{c.answerCount}</td>
                      <td className="num">{c.submissionCount}</td>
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
