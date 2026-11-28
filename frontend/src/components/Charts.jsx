import { useT } from '../i18n/index.jsx';
// Gráficos simples em SVG, sem biblioteca.

// values: números (precisa de pelo menos 2).
export function Sparkline({ values, label }) {
  const w = 260;
  const h = 64;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 6 - ((v - min) / (max - min || 1)) * (h - 12);
    return [x, y];
  });
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="sparkline" role="img" aria-label={label}>
      <polyline points={pts.map((p) => p.join(',')).join(' ')} />
      <circle cx={lx} cy={ly} r="3.5" />
    </svg>
  );
}

// values: precisão (0–100) por semana, da mais antiga para a atual; null = semana sem desafio.
export function PrecisionChart({ values }) {
  const t = useT();
  const W = 600;
  const H = 230;
  const left = 45;
  const right = 584;
  const yOf = (p) => 200 - p * 1.8; // 0% embaixo, 100% em cima
  const xOf = (i) => (values.length === 1 ? right : left + (i * (right - left)) / (values.length - 1));
  const pts = values.flatMap((v, i) => (v === null ? [] : [[xOf(i), yOf(v), v]]));
  const line = pts.map((p) => `${p[0]},${p[1]}`).join(' ');
  const [lx, ly, last] = pts[pts.length - 1];
  const [fx, , first] = pts[0];

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="precision-chart"
      role="img"
      aria-label={t('Precisão foi de {first}% para {last}% nas últimas {n} semanas', { first, last, n: values.length })}
    >
      <g className="precision-chart__axis">
        {[100, 75, 50, 25, 0].map((p) => (
          <g key={p}>
            <line x1="40" x2="590" y1={yOf(p)} y2={yOf(p)} className={p === 0 ? 'base' : ''} />
            <text x="30" y={yOf(p) + 4} textAnchor="end">
              {p}%
            </text>
          </g>
        ))}
        <text x={left} y="222">
          {t('{n} sem. atrás', { n: values.length })}
        </text>
        <text x={right} y="222" textAnchor="end">
          {t('esta semana')}
        </text>
      </g>
      {pts.length > 1 && (
        <>
          <polygon points={`${line} ${lx},200 ${fx},200`} className="precision-chart__area" />
          <polyline points={line} className="precision-chart__line" />
        </>
      )}
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i === pts.length - 1 ? 4.5 : 3} className="precision-chart__dot" />
      ))}
      <text x={lx} y={ly - 14} textAnchor="end" className="precision-chart__label">
        {last}%
      </text>
    </svg>
  );
}

const SHADES = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)'];

// days: [{ date, count }] de GET /me/stats (105 dias, até hoje).
export function ActivityHeatmap({ days }) {
  const t = useT();
  return (
    <div className="heatmap-scroll">
      <div
        className="heatmap"
        role="img"
        aria-label={t('Desafios feitos por dia nos últimos {n} dias', { n: days.length })}
      >
        {days.map((d) => (
          <span
            key={d.date}
            title={`${d.date}: ${d.count} ${d.count === 1 ? t('desafio') : t('desafios')}`}
            style={{ background: SHADES[Math.min(d.count, 2)] }}
          />
        ))}
      </div>
    </div>
  );
}
