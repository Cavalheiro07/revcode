import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmButton } from '../../components/admin/AdminUi.jsx';
import { ErrorBox, FormMessage, Loading } from '../../components/Status.jsx';
import { ROLES, formatDateTime } from '../../lib/admin.js';
import { api } from '../../lib/api.js';
import { formatDay } from '../../lib/format.js';
import { useApi } from '../../lib/useApi.js';
import { useFormStatus } from '../../lib/useFormStatus.js';
import { useAuth } from '../../state/AuthContext.jsx';
import { useT } from '../../i18n/index.jsx';

function ProfileForm({ user, isSelf, onSaved }) {
  const t = useT();
  const { setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState(user.role);
  const form = useFormStatus();

  async function handleSubmit(e) {
    e.preventDefault();
    // Manda só o que mudou.
    const body = {};
    if (name.trim() !== user.name) body.name = name.trim();
    if (email.trim().toLowerCase() !== user.email) body.email = email.trim();
    if (role !== user.role) body.role = role;
    if (Object.keys(body).length === 0) return form.fail(t('Nada para salvar.'));
    await form.run(async () => {
      const updated = await api(`/admin/users/${user.id}`, { method: 'PATCH', body });
      // Editou a si mesmo: o cabeçalho (e o acesso ao admin) acompanham.
      if (isSelf) setUser(updated);
      onSaved(updated);
    }, t('Dados salvos.'));
  }

  return (
    <section className="card account-card">
      <h2>{t('Dados')}</h2>
      <form className="form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field__label">{t('Nome')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </label>
        <label className="field">
          <span className="field__label">{t('E-mail')}</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field__label">{t('Papel')}</span>
          <select className="select" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {t(r.label)}
              </option>
            ))}
          </select>
          {isSelf && role === 'USER' && user.role === 'ADMIN' && (
            <span className="field__hint">{t('Você vai perder o acesso a esta área ao salvar.')}</span>
          )}
        </label>
        <FormMessage error={form.error} ok={form.ok} />
        <div>
          <button type="submit" className="btn btn--primary" disabled={form.busy}>
            {form.busy ? t('Salvando…') : t('Salvar')}
          </button>
        </div>
      </form>
    </section>
  );
}

function PasswordForm({ userId }) {
  const t = useT();
  const [password, setPassword] = useState('');
  const form = useFormStatus();

  async function handleSubmit(e) {
    e.preventDefault();
    if (password.length < 8) return form.fail(t('A senha precisa ter pelo menos 8 caracteres.'));
    const ok = await form.run(
      () => api(`/admin/users/${userId}/password`, { method: 'PUT', body: { newPassword: password } }),
      t('Senha definida. Passe a nova senha para a pessoa.'),
    );
    if (ok) setPassword('');
  }

  return (
    <section className="card account-card">
      <h2>{t('Nova senha')}</h2>
      <form className="form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field__label">{t('Nova senha')}</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
          />
          <span className="field__hint">{t('Pelo menos 8 caracteres.')}</span>
        </label>
        <FormMessage error={form.error} ok={form.ok} />
        <div>
          <button type="submit" className="btn btn--primary" disabled={form.busy}>
            {form.busy ? t('Salvando…') : t('Definir senha')}
          </button>
        </div>
      </form>
    </section>
  );
}

export default function UserDetail() {
  const t = useT();
  const { id } = useParams();
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(`/admin/users/${id}`);
  const [user, setUser] = useState(null);
  const remove = useFormStatus();
  useEffect(() => setUser(data), [data]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !user) return <Loading label={t('Carregando o usuário…')} />;

  const isSelf = user.id === me.id;

  async function handleDelete() {
    const ok = await remove.run(() => api(`/admin/users/${user.id}`, { method: 'DELETE' }), null);
    if (ok) navigate('/admin/usuarios', { replace: true });
  }

  return (
    <div className="account stack">
      <div className="challenge-head__copy">
        <Link to="/admin/usuarios" className="small">
          {t('← Usuários')}
        </Link>
        <h1 className="page-title page-title--sm">{user.name}</h1>
        <span className="small muted">
          {user.email} · {t('desde {date}', { date: formatDateTime(user.createdAt) })}
        </span>
      </div>

      <div className="kpis">
        <div className="card kpi">
          <div className="eyebrow">{t('Envios')}</div>
          <div className="kpi__value">{user.submissionCount}</div>
        </div>
        <div className="card kpi">
          <div className="eyebrow">{t('Pontos')}</div>
          <div className="kpi__value">{user.totalPoints}</div>
        </div>
        <div className="card kpi">
          <div className="eyebrow">{t('Precisão')}</div>
          <div className="kpi__value">{user.precision === null ? '–' : `${user.precision}%`}</div>
        </div>
        <div className="card kpi">
          <div className="eyebrow">{t('Último jogo')}</div>
          <div className="kpi__value">{user.lastPlayedAt ? formatDay(user.lastPlayedAt) : '–'}</div>
        </div>
      </div>

      <ProfileForm key={user.id} user={user} isSelf={isSelf} onSaved={(u) => setUser((prev) => ({ ...prev, ...u }))} />
      <PasswordForm userId={user.id} />

      <section className="card account-card account-card--danger">
        <h2>{t('Excluir usuário')}</h2>
        {isSelf ? (
          <p className="small text-2">
            {t('Esta é a sua conta. Para excluí-la, use')} <Link to="/conta">{t('Sua conta')}</Link>.
          </p>
        ) : (
          <>
            <p className="small text-2">{t('Apaga a conta e todo o histórico de envios. Não dá para desfazer.')}</p>
            <FormMessage error={remove.error} />
            <div>
              <ConfirmButton confirmLabel="Excluir definitivamente" onConfirm={handleDelete} busy={remove.busy}>
                {t('Excluir usuário…')}
              </ConfirmButton>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
