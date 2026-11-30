import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CodeText from '../../components/CodeText.jsx';
import { ErrorBox, FormMessage, Loading } from '../../components/Status.jsx';
import { categoryLabel } from '../../data/categories.js';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/useApi.js';
import { useFormStatus } from '../../lib/useFormStatus.js';
import { useT } from '../../i18n/index.jsx';

// Ponte com o gerador de desafios (serviço das IAs, backend/src/modules/admin-ia.ts). O que vem de lá entra como
// rascunho: a revisão e a publicação continuam na lista de desafios.
const POLL_MS = 3000;
const MAX_GENERATE = 50;
const MODEL_LABEL = { contexto: 'Contexto (IA 1)', solucao: 'Solução (IA 2)', injetora: 'Injetora (IA 3)' };

function StatusCard({ status, onReload }) {
  const t = useT();
  if (!status.online) {
    return (
      <div className="card error-box" role="alert">
        <div className="strong">{t('Gerador fora do ar')}</div>
        <div className="small text-2">{status.message}</div>
        <div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={onReload}>
            {t('Verificar de novo')}
          </button>
        </div>
      </div>
    );
  }
  const generation = status.generation ?? {};
  return (
    <div className="kpis">
      <div className="card kpi">
        <div className="small muted">{t('Modo')}</div>
        <div className="kpi__value">{status.mode === 'mock' ? t('Teste') : t('Modelos')}</div>
        <div className="xsmall muted">
          {status.mode === 'mock' ? t('desafios do dataset, sem modelos') : t('os 3 modelos treinados')}
        </div>
      </div>
      <div className="card kpi">
        <div className="small muted">{t('Modelos')}</div>
        {status.models ? (
          Object.entries(status.models).map(([model, state]) => (
            <div key={model} className="small">
              {MODEL_LABEL[model] ? t(MODEL_LABEL[model]) : model}:{' '}
              <span className={`pill ${state === 'ok' ? 'pill--published' : 'pill--alert'}`}>{state}</span>
            </div>
          ))
        ) : (
          <div className="small">{t('Não se aplica no modo de teste.')}</div>
        )}
      </div>
      <div className="card kpi">
        <div className="small muted">{t('Última geração')}</div>
        <div className="kpi__value">
          {generation.gerados ?? 0}/{generation.pedidos ?? 0}
        </div>
        <div className="xsmall muted">
          {generation.rodando ? t('gerando…') : t('{n} tentativas', { n: generation.tentativas ?? 0 })}
          {generation.erro ? ` · ${t('erro:')} ${generation.erro}` : ''}
        </div>
      </div>
    </div>
  );
}

function Preview({ item }) {
  const t = useT();
  const lines = item.challenge.code.replace(/\n$/, '').split('\n');
  const marked = new Map((item.challenge.answers ?? []).map((a) => [a.line, a]));
  return (
    <details>
      <summary className="small">{t('Ver código e gabarito')}</summary>
      {item.challenge.context && <p className="small text-2">{item.challenge.context}</p>}
      <div className="code">
        <div className="code__body code__body--scroll">
          {lines.map((line, i) => (
            <div key={i} className={`code-row code-row--compact${marked.has(i + 1) ? ' code-row--marked' : ''}`}>
              <span className="code-row__no">{i + 1}</span>
              <CodeText line={line} />
            </div>
          ))}
        </div>
      </div>
      {marked.size > 0 && (
        <ul className="small">
          {[...marked.values()].map((a) => (
            <li key={a.line}>
              {t('Linha {n}', { n: a.line })}: <strong>{categoryLabel(a.category)}</strong> ({a.rule}) · {a.explanation}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export default function IaGenerator() {
  const t = useT();
  const status = useApi('/admin/ia/status');
  const queue = useApi('/admin/ia/queue');
  const [quantity, setQuantity] = useState(5);
  const [selected, setSelected] = useState(new Set());
  const [result, setResult] = useState(null);
  const generate = useFormStatus();
  const importing = useFormStatus();
  const running = status.data?.generation?.rodando;

  // Enquanto gera, atualiza o andamento e a fila sozinho.
  const { reload: reloadStatus } = status;
  const { reload: reloadQueue } = queue;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      reloadStatus();
      reloadQueue();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, reloadStatus, reloadQueue]);

  async function handleGenerate(e) {
    e.preventDefault();
    const ok = await generate.run(
      () => api('/admin/ia/generate', { method: 'POST', body: { quantity: Number(quantity) } }),
      null,
    );
    if (ok) reloadStatus();
  }

  async function handleImport() {
    setResult(null);
    const ok = await importing.run(async () => {
      setResult(await api('/admin/ia/import', { method: 'POST', body: { ids: [...selected] } }));
    }, null);
    if (ok) {
      setSelected(new Set());
      reloadQueue();
    }
  }

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const items = queue.data?.items ?? [];
  const importable = items.filter((i) => i.importable);

  return (
    <>
      <div className="challenge-head">
        <div className="challenge-head__copy">
          <Link to="/admin/desafios" className="small">
            {t('← Desafios')}
          </Link>
          <h1 className="page-title page-title--sm">{t('Gerar com IA')}</h1>
          <p className="text-2">
            {t(
              'O gerador escreve o problema, a solução limpa e a versão com os erros, e confere o gabarito sozinho. O que você importar entra como',
            )}{' '}
            <strong>{t('rascunho')}</strong>
            {t(': revise e publique na lista de desafios.')}
          </p>
        </div>
      </div>

      {status.loading && !status.data && <Loading label={t('Verificando o gerador…')} />}
      {status.error && <ErrorBox error={status.error} onRetry={reloadStatus} />}
      {status.data && <StatusCard status={status.data} onReload={reloadStatus} />}

      {status.data?.online && (
        <form className="card account-card" onSubmit={handleGenerate}>
          <div className="row-gap row-gap--sm">
            <label className="field">
              <span className="field__label">{t('Quantos desafios gerar')}</span>
              <input
                className="input"
                type="number"
                min={1}
                max={MAX_GENERATE}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </label>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={generate.busy || running || !status.data.ready}
            >
              {running ? t('Gerando…') : t('Gerar')}
            </button>
          </div>
          <p className="xsmall muted">
            {t(
              'Com os modelos em CPU, cada desafio leva alguns minutos e boa parte das tentativas é descartada pelo auditor. Gere com antecedência.',
            )}
          </p>
          <FormMessage error={generate.error} />
        </form>
      )}

      <section className="card panel">
        <div className="panel__head">
          <h2 className="panel__title">{t('Fila do gerador')}</h2>
          <div className="row-gap row-gap--sm">
            <Link className="btn btn--secondary btn--sm" to="/admin/ia/revisao">
              {t('Revisar um a um')}
            </Link>
            <button type="button" className="btn btn--secondary btn--sm" onClick={reloadQueue}>
              {t('Atualizar')}
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={selected.size === 0 || importing.busy}
              onClick={handleImport}
            >
              {importing.busy ? t('Importando…') : t('Importar {n} como rascunho', { n: selected.size || '' })}
            </button>
          </div>
        </div>
        <FormMessage error={importing.error} />
        {result && (
          <div className="form-msg form-msg--ok" role="status">
            {result.count} {result.count === 1 ? t('desafio importado') : t('desafios importados')} {t('como rascunho')}
            . <Link to="/admin/desafios?status=DRAFT&origin=IA">{t('Revisar e publicar')}</Link>
            {result.skipped.length > 0 &&
              ` · ${t('{n} pulado(s):', { n: result.skipped.length })} ${result.skipped.map((s) => s.reason).join(' ')}`}
          </div>
        )}
        {queue.loading && !queue.data && <Loading label={t('Carregando a fila…')} />}
        {queue.error && <ErrorBox error={queue.error} onRetry={reloadQueue} />}
        {queue.data &&
          (items.length === 0 ? (
            <div className="empty">{t('Nenhum desafio gerado ainda.')}</div>
          ) : (
            <>
              <p className="xsmall muted">
                {t(
                  '{n} de {total} podem ser importados. O jogo aceita um problema por linha, de 3 a 6: o que não cabe aparece com o motivo.',
                  { n: importable.length, total: items.length },
                )}
              </p>
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th />
                      <th>{t('Desafio')}</th>
                      <th>{t('Categorias')}</th>
                      <th>{t('Situação')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={t('Selecionar {title}', { title: item.challenge.title })}
                            disabled={!item.importable}
                            checked={selected.has(item.id)}
                            onChange={() => toggle(item.id)}
                          />
                        </td>
                        <td>
                          <Link className="strong" to={`/admin/ia/revisao?id=${encodeURIComponent(item.id)}`}>
                            {item.challenge.title}
                          </Link>
                          {item.attention && (
                            <div className="pill pill--alert">
                              {t('Atenção:')} {item.attention}
                            </div>
                          )}
                          <Preview item={item} />
                        </td>
                        <td className="small">{item.categories.map(categoryLabel).join(', ')}</td>
                        <td className="small">
                          {item.importedAs ? (
                            <Link to={`/admin/desafios/${item.importedAs}`}>{t('Importado')}</Link>
                          ) : item.importable ? (
                            <span className="pill pill--published">{t('Pode importar')}</span>
                          ) : (
                            <span className="text-2">{item.reason}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ))}
      </section>
    </>
  );
}
