import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmButton, StatusPill } from '../../components/admin/AdminUi.jsx';
import { ErrorBox, FormMessage, Loading } from '../../components/Status.jsx';
import { DAILY_SIZE, addDaysYmd, todayYmd, toQuery, weekday } from '../../lib/admin.js';
import { api } from '../../lib/api.js';
import { formatDay } from '../../lib/format.js';
import { useApi } from '../../lib/useApi.js';
import { useFormStatus } from '../../lib/useFormStatus.js';
import { useT } from '../../i18n/index.jsx';

// Quantos dias aparecem por vez (a API aceita até 92).
const WINDOW = 28;

function DayEditor({ day, published, scheduledOn, onDone, onCancel }) {
  const t = useT();
  const [ids, setIds] = useState(() => Array.from({ length: DAILY_SIZE }, (_, i) => day?.challenges[i]?.id ?? ''));
  const form = useFormStatus();

  async function handleSubmit(e) {
    e.preventDefault();
    const challengeIds = ids.filter(Boolean);
    if (challengeIds.length === 0) return form.fail(t('Escolha pelo menos um desafio.'));
    if (new Set(challengeIds).size !== challengeIds.length) return form.fail(t('Não repita desafios.'));
    const ok = await form.run(() => api(`/admin/daily/${day.date}`, { method: 'PUT', body: { challengeIds } }), null);
    if (ok) onDone();
  }

  return (
    <form className="day-editor" onSubmit={handleSubmit}>
      {ids.map((value, i) => (
        <label key={i} className="field">
          <span className="field__label">
            {t('Desafio {n}', { n: i + 1 })}
            {i > 0 ? ` ${t('(opcional)')}` : ''}
          </span>
          <select
            className="select"
            value={value}
            onChange={(e) => setIds((list) => list.map((v, j) => (j === i ? e.target.value : v)))}
          >
            <option value="">{i === 0 ? t('Escolha…') : t('Nenhum')}</option>
            {published.map((c) => {
              const other = scheduledOn.get(c.id);
              return (
                <option key={c.id} value={c.id}>
                  {c.title}
                  {other && other !== day.date ? ` ${t('(já em {date})', { date: formatDay(other) })}` : ''}
                </option>
              );
            })}
          </select>
        </label>
      ))}
      <FormMessage error={form.error} />
      <div className="row-gap row-gap--sm">
        <button type="submit" className="btn btn--primary btn--sm" disabled={form.busy}>
          {form.busy ? t('Salvando…') : t('Salvar dia')}
        </button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={onCancel} disabled={form.busy}>
          {t('Cancelar')}
        </button>
      </div>
    </form>
  );
}

export default function Calendar() {
  const t = useT();
  const today = todayYmd();
  const [from, setFrom] = useState(today);
  const to = addDaysYmd(from, WINDOW - 1);
  const [editing, setEditing] = useState(null);
  const action = useFormStatus();

  const calendar = useApi(`/admin/daily${toQuery({ from, to })}`);
  // Só publicados podem ser escalados. 100 é o máximo por página da API.
  const published = useApi('/admin/challenges?status=PUBLISHED&pageSize=100');

  const byDate = new Map((calendar.data?.days ?? []).map((d) => [d.date, d]));
  const scheduledOn = new Map();
  for (const d of calendar.data?.days ?? []) for (const c of d.challenges) scheduledOn.set(c.id, d.date);
  const dates = Array.from({ length: WINDOW }, (_, i) => addDaysYmd(from, i));

  function move(days) {
    setEditing(null);
    setFrom((f) => addDaysYmd(f, days));
  }

  async function clear(date) {
    const ok = await action.run(
      () => api(`/admin/daily/${date}`, { method: 'DELETE' }),
      t('Dia {date} limpo.', { date: formatDay(date) }),
    );
    if (ok) calendar.reload();
  }

  return (
    <>
      <div className="challenge-head">
        <div className="challenge-head__copy">
          <h1 className="page-title">{t('Calendário')}</h1>
          <p className="small text-2">
            {t(
              'Dias sem escolha ficam no automático: no próprio dia a API pega os {n} publicados mais antigos que nunca caíram. Depois que alguém joga, o dia trava.',
              { n: DAILY_SIZE },
            )}
          </p>
        </div>
        <div className="row-gap row-gap--sm">
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => move(-WINDOW)}>
            {t('← Anterior')}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              setEditing(null);
              setFrom(today);
            }}
            disabled={from === today}
          >
            {t('Hoje')}
          </button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => move(WINDOW)}>
            {t('Próximo →')}
          </button>
        </div>
      </div>
      <FormMessage error={action.error} ok={action.ok} />

      {calendar.error && <ErrorBox error={calendar.error} onRetry={calendar.reload} />}
      {published.error && <ErrorBox error={published.error} onRetry={published.reload} />}
      {!calendar.data && calendar.loading && <Loading label={t('Carregando o calendário…')} />}
      {calendar.data && (
        <section className="card panel">
          <div className="small muted">{t('{from} a {to}', { from: formatDay(from), to: formatDay(to) })}</div>
          <ul className="calendar">
            {dates.map((date) => {
              const day = byDate.get(date);
              const played = (day?.submissionCount ?? 0) > 0;
              const isEditing = editing === date;
              return (
                <li key={date} className={`calendar__day${date === today ? ' calendar__day--today' : ''}`}>
                  <div className="calendar__date">
                    <span className="strong">{formatDay(date)}</span>
                    <span className="xsmall muted">{date === today ? t('hoje') : weekday(date)}</span>
                  </div>
                  <div className="calendar__main">
                    {isEditing ? (
                      <DayEditor
                        day={day ?? { date, challenges: [] }}
                        published={published.data?.items ?? []}
                        scheduledOn={scheduledOn}
                        onCancel={() => setEditing(null)}
                        onDone={() => {
                          setEditing(null);
                          action.succeed(t('Dia {date} salvo.', { date: formatDay(date) }));
                          calendar.reload();
                        }}
                      />
                    ) : day ? (
                      <ol className="calendar__list">
                        {day.challenges.map((c) => (
                          <li key={c.id}>
                            <Link to={`/admin/desafios/${c.id}`}>{c.title}</Link>
                            {c.status !== 'PUBLISHED' && <StatusPill status={c.status} />}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <span className="small muted">{date < today ? t('Sem desafios') : t('Automático')}</span>
                    )}
                  </div>
                  {!isEditing && (
                    <div className="calendar__actions">
                      {played ? (
                        <span className="pill">
                          {day.submissionCount} {day.submissionCount === 1 ? t('envio') : t('envios')} · {t('travado')}
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() => setEditing(date)}
                            disabled={!published.data}
                          >
                            {day ? t('Trocar') : t('Definir')}
                          </button>
                          {day && (
                            <ConfirmButton confirmLabel="Limpar dia" onConfirm={() => clear(date)} busy={action.busy}>
                              {t('Limpar')}
                            </ConfirmButton>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
