import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { statusLabel } from '../../lib/admin.js';
import { useT } from '../../i18n/index.jsx';

// Peças pequenas repetidas nas telas de admin.
export function StatusPill({ status }) {
  return <span className={`pill pill--${status.toLowerCase()}`}>{statusLabel(status)}</span>;
}

export function AdminNav() {
  const t = useT();
  return (
    <nav className="admin-nav" aria-label={t('Administração')}>
      <NavLink to="/admin" end>
        {t('Painel')}
      </NavLink>
      <NavLink to="/admin/desafios">{t('Desafios')}</NavLink>
      <NavLink to="/admin/ia">{t('Gerar com IA')}</NavLink>
      <NavLink to="/admin/calendario">{t('Calendário')}</NavLink>
      <NavLink to="/admin/usuarios">{t('Usuários')}</NavLink>
    </nav>
  );
}

export function Pager({ page, pageSize, total, onPage }) {
  const t = useT();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  return (
    <div className="pager">
      <span className="small muted">
        {total === 1
          ? t('{total} item · página {page} de {pages}', { total, page, pages })
          : t('{total} itens · página {page} de {pages}', { total, page, pages })}
      </span>
      <div className="row-gap row-gap--sm">
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          {t('Anterior')}
        </button>
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          {t('Próxima')}
        </button>
      </div>
    </div>
  );
}

// Ação destrutiva em dois cliques: o primeiro só pede confirmação.
export function ConfirmButton({ children, confirmLabel, onConfirm, busy }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="btn btn--sm btn--secondary" onClick={() => setAsking(true)} disabled={busy}>
        {children}
      </button>
    );
  }
  return (
    <span className="row-gap row-gap--sm">
      <button
        type="button"
        className="btn btn--sm btn--danger"
        disabled={busy}
        onClick={async () => {
          await onConfirm();
          setAsking(false);
        }}
      >
        {busy ? t('Aguarde…') : confirmLabel ? t(confirmLabel) : t('Confirmar')}
      </button>
      <button type="button" className="btn btn--sm btn--secondary" onClick={() => setAsking(false)} disabled={busy}>
        {t('Cancelar')}
      </button>
    </span>
  );
}
