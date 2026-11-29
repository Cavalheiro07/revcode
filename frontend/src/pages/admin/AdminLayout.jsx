import { Navigate, Outlet } from 'react-router-dom';
import AppHeader from '../../components/AppHeader.jsx';
import { AdminNav } from '../../components/admin/AdminUi.jsx';
import { useAuth } from '../../state/AuthContext.jsx';
import { useT } from '../../i18n/index.jsx';

// Só para admin: quem não é volta para o painel do jogador. A API também barra (403).
export default function AdminLayout() {
  const t = useT();
  const { user } = useAuth();
  if (user.role !== 'ADMIN') return <Navigate to="/hoje" replace />;
  return (
    <div className="shell">
      <AppHeader />
      <main className="container page page--tight">
        <div className="admin-head">
          <span className="eyebrow">{t('Administração')}</span>
          <AdminNav />
        </div>
        <Outlet />
      </main>
    </div>
  );
}
