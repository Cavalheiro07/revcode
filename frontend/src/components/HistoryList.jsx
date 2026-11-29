import { Link } from 'react-router-dom';
import { formatDay, formatLabel, formatPoints } from '../lib/format.js';
import { useT } from '../i18n/index.jsx';

function pointsClass(points) {
  if (points > 0) return 'text-ok';
  if (points < 0) return 'text-bad';
  return 'muted';
}

// items: itens de GET /me/history
export default function HistoryList({ items }) {
  const t = useT();
  return (
    <ul className="history-list">
      {items.map((h) => (
        <li key={h.id} className="history-list__item">
          <div className="history-list__main">
            <div className="strong">
              <Link to={`/desafio/${h.challengeId}/resultado`}>{h.title}</Link>
            </div>
            <div className="xsmall muted">
              {formatDay(h.date)} · {formatLabel(h.format).toLowerCase()}
            </div>
          </div>
          <div className="dots" aria-label={t('{found} de {total} encontrados', { found: h.found, total: h.total })}>
            {Array.from({ length: h.total }, (_, k) => (
              <span key={k} className={k < h.found ? 'on' : ''} />
            ))}
          </div>
          <div className={`mono strong history-list__pts ${pointsClass(h.points)}`}>{formatPoints(h.points)}</div>
        </li>
      ))}
    </ul>
  );
}
