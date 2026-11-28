import { Link } from 'react-router-dom';
import { useT } from '../i18n/index.jsx';

// Estados de carregando e erro, reaproveitados em todas as telas.
export function Loading({ label }) {
  const t = useT();
  return (
    <div className="card card--dashed empty" role="status">
      {label ?? t('Carregando…')}
    </div>
  );
}

export function ErrorBox({ error, onRetry, backTo }) {
  const t = useT();
  return (
    <div className="card error-box" role="alert">
      <div className="strong">{t('Não deu certo.')}</div>
      <div className="small text-2">{error?.message ?? t('Erro inesperado.')}</div>
      <div className="row-gap row-gap--sm">
        {onRetry && (
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            {t('Tentar de novo')}
          </button>
        )}
        {backTo && (
          <Link className="btn btn--secondary" to={backTo}>
            {t('Voltar ao painel')}
          </Link>
        )}
      </div>
    </div>
  );
}

export function FormMessage({ error, ok }) {
  if (error) {
    return (
      <div className="form-msg form-msg--error" role="alert">
        {error}
      </div>
    );
  }
  if (ok) {
    return (
      <div className="form-msg form-msg--ok" role="status">
        {ok}
      </div>
    );
  }
  return null;
}
