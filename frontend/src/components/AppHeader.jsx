import { Link, NavLink } from 'react-router-dom';
import { initials } from '../lib/format.js';
import { useAuth } from '../state/AuthContext.jsx';
import { usePreferences } from '../state/PreferencesContext.jsx';
import { useStats } from '../state/StatsContext.jsx';
import { FlameIcon, LogoMark, StarIcon } from './Icons.jsx';
import LanguageToggle from './LanguageToggle.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import { useT } from '../i18n/index.jsx';

export function Brand({ withName = true }) {
  const t = useT();
  return (
    <Link to="/hoje" className="brand" aria-label={t('RevCode, ir para hoje')}>
      <LogoMark />
      {withName && <span className="brand__name">{t('RevCode')}</span>}
    </Link>
  );
}

export function StreakPill({ extra }) {
  const t = useT();
  const { data } = useStats();
  const streak = data ? data.streak : '–';
  return (
    <span className="pill pill--yellow">
      <FlameIcon />
      {streak} {streak === 1 ? t('dia') : t('dias')}
      {extra ? ` · ${extra}` : ''}
    </span>
  );
}

export default function AppHeader() {
  const t = useT();
  const { user, logout } = useAuth();
  const { premium } = usePreferences();
  return (
    <header className="app-header">
      <div className="container app-header__inner">
        <Brand />
        <nav className="nav" aria-label={t('Principal')}>
          <NavLink to="/hoje">{t('Hoje')}</NavLink>
          <NavLink to="/historico">{t('Histórico')}</NavLink>
          <NavLink to="/metricas">{t('Métricas')}</NavLink>
          <NavLink to="/premium" className="nav-premium">
            <StarIcon size={13} />
            Premium
          </NavLink>
          {user.role === 'ADMIN' && <NavLink to="/admin">{t('Admin')}</NavLink>}
        </nav>
        <div className="app-header__right">
          <StreakPill />
          <LanguageToggle />
          <ThemeToggle />
          <Link to="/conta" className="small strong user-link hide-sm">
            {user.name}
          </Link>
          {premium.active && (
            <Link to="/premium" className="badge-premium hide-sm" title={t('Você é Premium')}>
              <StarIcon size={12} />
              Premium
            </Link>
          )}
          <Link
            to="/conta"
            className="avatar"
            title={`${user.name} · ${t('minha conta')}`}
            aria-label={t('Minha conta')}
          >
            {initials(user.name)}
          </Link>
          <button type="button" className="btn btn--secondary btn--sm" onClick={logout}>
            {t('Sair')}
          </button>
        </div>
      </div>
    </header>
  );
}

// Cabeçalho enxuto das telas de desafio e correção: logo / título da etapa.
export function FocusHeader({ title, children, right }) {
  return (
    <header className="app-header">
      <div className="container app-header__inner">
        <div className="crumbs">
          <Brand withName={false} />
          <span className="crumbs__sep">/</span>
          <span className="crumbs__title">{title}</span>
          {children}
        </div>
        <div className="app-header__right">
          {right}
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
