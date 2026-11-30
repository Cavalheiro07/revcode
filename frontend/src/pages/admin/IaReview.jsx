import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CodeText from '../../components/CodeText.jsx';
import { ErrorBox, FormMessage, Loading } from '../../components/Status.jsx';
import { categoryLabel } from '../../data/categories.js';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/useApi.js';
import { useFormStatus } from '../../lib/useFormStatus.js';
import { useT } from '../../i18n/index.jsx';

// Revisão dos desafios gerados, um por vez: o contexto como a IA escreveu, o código com as linhas do gabarito,
// a versão limpa e os avisos do gerador. Daqui o revisor importa (vira rascunho) ou rejeita (sai da fila).

function byLine(items) {
  const map = new Map();
  for (const item of items) map.set(item.linha, [...(map.get(item.linha) ?? []), item]);
  return map;
}

function CodeView({ title, code, marks }) {
  const lines = code.replace(/\n$/, '').split('\n');
  return (
    <div className="review-code">
      <div className="small strong">{title}</div>
      <div className="code">
        <div className="code__body code__body--scroll">
          {lines.map((line, i) => {
            const items = marks?.get(i + 1);
            return (
              <div key={i} className={`code-row code-row--compact${items ? ' code-row--marked' : ''}`}>
                <span className="code-row__no">{i + 1}</span>
                <CodeText line={line} />
                {items && (
                  <span className="tag tag--marker">
                    {[...new Set(items.map((x) => categoryLabel(x.categoria)))].join(' + ')}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ItemStatus({ item }) {
  const t = useT();
  if (item.importedAs) return <span className="pill pill--published">{t('Importado')}</span>;
  if (item.importable) return <span className="pill pill--published">{t('Pode importar')}</span>;
  return <span className="pill pill--alert">{t('Não cabe no jogo')}</span>;
}

function ReviewDetail({ item, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const action = useFormStatus();
  const marks = byLine(item.generatorAnswers);

  async function importIt() {
    const ok = await action.run(() => api('/admin/ia/import', { method: 'POST', body: { ids: [item.id] } }), null);
    if (ok) onDone();
  }

  async function reject(e) {
    e.preventDefault();
    const ok = await action.run(
      () => api(`/admin/ia/queue/${encodeURIComponent(item.id)}/reject`, { method: 'POST', body: { reason } }),
      null,
    );
    if (ok) {
      setReason('');
      onDone();
    }
  }

  const missing = item.requested.filter((c) => !item.categories.includes(c));
  const extra = item.categories.filter((c) => item.requested.length && !item.requested.includes(c));

  return (
    <div className="split__main">
      <div className="card panel">
        <div className="panel__head">
          <h2 className="panel__title">{item.challenge.title}</h2>
          <ItemStatus item={item} />
        </div>
        <div className="xsmall muted mono">
          {item.id}
          {item.createdAt ? ` · ${t('gerado em')} ${item.createdAt}` : ''}
        </div>
        {item.attention && (
          <div className="form-msg form-msg--error" role="alert">
            <strong>{t('Atenção:')}</strong> {item.attention}
          </div>
        )}
        {item.mandatoryReview && !item.attention && (
          <div className="form-msg form-msg--error">{t('O gerador marcou este desafio para revisão obrigatória.')}</div>
        )}
        {item.reason && (
          <div className="form-msg form-msg--error">
            <strong>{t('Não dá para importar:')}</strong> {item.reason}
          </div>
        )}
        <div className="small">
          <strong>{t('Categorias no gabarito:')}</strong> {item.categories.map(categoryLabel).join(', ')}
          {item.requested.length > 0 && (
            <>
              {' '}
              · {t('pedidas:')} {item.requested.map(categoryLabel).join(', ')}
              {missing.length > 0 && ` · ${t('faltaram:')} ${missing.map(categoryLabel).join(', ')}`}
              {extra.length > 0 && ` · ${t('a mais:')} ${extra.map(categoryLabel).join(', ')}`}
            </>
          )}
        </div>
      </div>

      <div className="card panel">
        <h3 className="panel__title">{t('Contexto gerado')}</h3>
        <pre className="review-context">{item.fullContext}</pre>
      </div>

      <div className="form-grid form-grid--2">
        <CodeView title={t('Código mostrado ao jogador')} code={item.challenge.code} marks={marks} />
        <CodeView title={t('Versão limpa (mostrada depois da resposta)')} code={item.challenge.cleanCode} />
      </div>

      <div className="card panel">
        <h3 className="panel__title">{t('Gabarito do gerador')}</h3>
        <ul className="small review-list">
          {[...marks.entries()].map(([line, items]) => (
            <li key={line}>
              <strong>{t('Linha {n}', { n: line })}</strong>:{' '}
              {items.map((x) => `${categoryLabel(x.categoria)} (${x.regra})`).join('; ')}
              <div className="text-2">{[...new Set(items.map((x) => x.explicacao))].join(' ')}</div>
            </li>
          ))}
        </ul>
        {item.suggestions.length > 0 && (
          <>
            <h3 className="panel__title">{t('Suspeitas que o auditor não confirmou')}</h3>
            <ul className="small review-list">
              {item.suggestions.map((s, i) => (
                <li key={i}>
                  {t('Linha {n}', { n: s.linha })}: {categoryLabel(s.categoria)}
                  {s.explicacao ? ` · ${s.explicacao}` : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {!item.importedAs && (
        <div className="card account-card">
          <FormMessage error={action.error} />
          {item.importable && (
            <div>
              <button type="button" className="btn btn--primary" disabled={action.busy} onClick={importIt}>
                {action.busy ? t('Aguarde…') : t('Importar como rascunho')}
              </button>
            </div>
          )}
          <form className="row-gap row-gap--sm" onSubmit={reject}>
            <label className="field review-reason">
              <span className="field__label">{t('Motivo da rejeição')}</span>
              <input
                className="input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                placeholder={t('ex.: o enunciado contradiz os exemplos')}
                required
              />
            </label>
            <button type="submit" className="btn btn--danger" disabled={action.busy || !reason.trim()}>
              {t('Rejeitar')}
            </button>
          </form>
        </div>
      )}
      {item.importedAs && (
        <div className="card account-card">
          <Link to={`/admin/desafios/${item.importedAs}`}>
            {t('Abrir o rascunho importado para revisar e publicar')}
          </Link>
        </div>
      )}
    </div>
  );
}

export default function IaReview() {
  const t = useT();
  const { data, error, loading, reload } = useApi('/admin/ia/queue');
  const [params, setParams] = useSearchParams();
  const items = data?.items ?? [];
  const selected = items.find((i) => i.id === params.get('id')) ?? items[0];

  function select(id) {
    setParams({ id }, { replace: true });
  }

  function next() {
    const index = items.findIndex((i) => i.id === selected?.id);
    const following = items[index + 1] ?? items[index - 1];
    if (following) select(following.id);
    reload();
  }

  return (
    <>
      <div className="challenge-head">
        <div className="challenge-head__copy">
          <Link to="/admin/ia" className="small">
            {t('← Gerar com IA')}
          </Link>
          <h1 className="page-title page-title--sm">{t('Revisar desafios gerados')}</h1>
          <p className="text-2">
            {t(
              'Confira se o enunciado faz sentido com o código, se o gabarito está certo e se não sobrou nenhum problema fora dele. Importar cria um rascunho; rejeitar tira o desafio da fila do gerador.',
            )}
          </p>
        </div>
      </div>

      {loading && !data && <Loading label={t('Carregando a fila…')} />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && items.length === 0 && (
        <div className="card card--dashed empty">{t('Nenhum desafio na fila do gerador.')}</div>
      )}
      {selected && (
        <div className="split">
          <aside className="split__side split__side--tight">
            <div className="card panel">
              <div className="small muted">{t('{n} na fila', { n: items.length })}</div>
              <ul className="review-queue">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`review-queue__item${item.id === selected.id ? ' review-queue__item--active' : ''}`}
                      onClick={() => select(item.id)}
                    >
                      <span className="small strong">{item.challenge.title}</span>
                      <span className="row-gap row-gap--sm">
                        <ItemStatus item={item} />
                        {item.attention && <span className="pill pill--alert">{t('Atenção')}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
          <ReviewDetail key={selected.id} item={selected} onDone={next} />
        </div>
      )}
    </>
  );
}
