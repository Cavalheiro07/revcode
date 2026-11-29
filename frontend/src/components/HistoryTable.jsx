import { Link } from 'react-router-dom';
import { formatDay, formatLabel, formatPoints } from '../lib/format.js';
import { useT } from '../i18n/index.jsx';

// items: itens de GET /me/history
export default function HistoryTable({ items }) {
  const t = useT();
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th>{t('Data')}</th>
            <th>{t('Desafio')}</th>
            <th>{t('Formato')}</th>
            <th>{t('Achados')}</th>
            <th className="num">{t('Pontos')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((h) => (
            <tr key={h.id}>
              <td className="muted">{formatDay(h.date)}</td>
              <td className="strong">
                <Link to={`/desafio/${h.challengeId}/resultado`}>{h.title}</Link>
              </td>
              <td className="muted">{formatLabel(h.format)}</td>
              <td>{t('{found} de {total}', { found: h.found, total: h.total })}</td>
              <td className={`num mono strong ${h.points > 0 ? 'text-ok' : h.points < 0 ? 'text-bad' : 'muted'}`}>
                {formatPoints(h.points)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
