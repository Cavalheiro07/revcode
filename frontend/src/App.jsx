import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import Landing from './pages/Landing.jsx';
import Today from './pages/Today.jsx';
import Challenge from './pages/Challenge.jsx';
import Result from './pages/Result.jsx';
import Metrics from './pages/Metrics.jsx';
import History from './pages/History.jsx';
import Account from './pages/Account.jsx';
import Premium from './pages/Premium.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Overview from './pages/admin/Overview.jsx';
import Challenges from './pages/admin/Challenges.jsx';
import ChallengeEdit from './pages/admin/ChallengeEdit.jsx';
import ChallengeImport from './pages/admin/ChallengeImport.jsx';
import IaGenerator from './pages/admin/IaGenerator.jsx';
import IaReview from './pages/admin/IaReview.jsx';
import Calendar from './pages/admin/Calendar.jsx';
import Users from './pages/admin/Users.jsx';
import UserDetail from './pages/admin/UserDetail.jsx';
import { LogoMark } from './components/Icons.jsx';
import { useAuth } from './state/AuthContext.jsx';
import { StatsProvider } from './state/StatsContext.jsx';
import { useT } from './i18n/index.jsx';

// Tela cheia enquanto o token salvo é validado (ou se a API não respondeu).
function Boot() {
  const t = useT();
  const { status, retry, logout } = useAuth();
  return (
    <div className="shell boot">
      <LogoMark size={40} />
      {status === 'error' ? (
        <div className="boot__msg" role="alert">
          <div className="strong">{t('Não foi possível falar com o servidor.')}</div>
          <div className="row-gap row-gap--sm">
            <button type="button" className="btn btn--primary" onClick={retry}>
              {t('Tentar de novo')}
            </button>
            <button type="button" className="btn btn--secondary" onClick={logout}>
              {t('Sair')}
            </button>
          </div>
        </div>
      ) : (
        <div className="muted" role="status">
          {t('Carregando…')}
        </div>
      )}
    </div>
  );
}

// Só entra logado. O StatsProvider é recriado a cada usuário.
function Protected() {
  const { token, user, status } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/" replace state={{ from: location.pathname }} />;
  if (status !== 'ready' || !user) return <Boot />;
  return (
    <StatsProvider key={user.id}>
      <Outlet />
    </StatsProvider>
  );
}

// A entrada é só para quem não está logado. Depois do login volta para onde a pessoa tentou ir.
function PublicOnly() {
  const { token, status } = useAuth();
  const location = useLocation();
  if (token && status === 'error') return <Boot />;
  if (token) return <Navigate to={location.state?.from ?? '/hoje'} replace />;
  return <Outlet />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/" element={<Landing />} />
      </Route>
      <Route element={<Protected />}>
        <Route path="/hoje" element={<Today />} />
        <Route path="/desafio/:id" element={<Challenge />} />
        <Route path="/desafio/:id/resultado" element={<Result />} />
        <Route path="/historico" element={<History />} />
        <Route path="/metricas" element={<Metrics />} />
        <Route path="/conta" element={<Account />} />
        <Route path="/premium" element={<Premium />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Overview />} />
          <Route path="desafios" element={<Challenges />} />
          <Route path="desafios/novo" element={<ChallengeEdit />} />
          <Route path="desafios/importar" element={<ChallengeImport />} />
          <Route path="ia" element={<IaGenerator />} />
          <Route path="ia/revisao" element={<IaReview />} />
          <Route path="desafios/:id" element={<ChallengeEdit />} />
          <Route path="calendario" element={<Calendar />} />
          <Route path="usuarios" element={<Users />} />
          <Route path="usuarios/:id" element={<UserDetail />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
