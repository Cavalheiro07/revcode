import { useState } from 'react';
import AppHeader from '../components/AppHeader.jsx';
import { FormMessage } from '../components/Status.jsx';
import { api } from '../lib/api.js';
import { useFormStatus } from '../lib/useFormStatus.js';
import { Link } from 'react-router-dom';
import { useAuth } from '../state/AuthContext.jsx';
import { usePreferences } from '../state/PreferencesContext.jsx';
import { translate, useT } from '../i18n/index.jsx';

function ProfileForm() {
  const t = useT();
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const form = useFormStatus();

  async function handleSubmit(e) {
    e.preventDefault();
    // Manda só o que mudou.
    const body = {};
    if (name.trim() !== user.name) body.name = name.trim();
    if (email.trim().toLowerCase() !== user.email) body.email = email.trim();
    if (Object.keys(body).length === 0) {
      form.fail(t('Nada para salvar: o nome e o e-mail são os mesmos.'));
      return;
    }
    await form.run(async () => {
      const updated = await api('/me', { method: 'PATCH', body });
      setUser(updated);
      setName(updated.name);
      setEmail(updated.email);
    }, t('Dados salvos.'));
  }

  return (
    <section className="card account-card">
      <h2>{t('Seus dados')}</h2>
      <form className="form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field__label">{t('Nome')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </label>
        <label className="field">
          <span className="field__label">{t('E-mail')}</span>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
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

function PasswordForm() {
  const t = useT();
  const { start } = useAuth();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const form = useFormStatus();

  async function handleSubmit(e) {
    e.preventDefault();
    if (newPassword.length < 8) return form.fail(t('A nova senha precisa ter pelo menos 8 caracteres.'));
    if (newPassword !== confirm) return form.fail(t('A confirmação não bate com a nova senha.'));
    // A troca invalida os tokens antigos (os outros aparelhos saem); este continua com o token novo.
    const ok = await form.run(
      async () => start(await api('/me/password', { method: 'PUT', body: { currentPassword, newPassword } })),
      t('Senha alterada.'),
    );
    if (ok) {
      setCurrent('');
      setNew('');
      setConfirm('');
    }
  }

  return (
    <section className="card account-card">
      <h2>{t('Trocar senha')}</h2>
      <form className="form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field__label">{t('Senha atual')}</span>
          <input
            className="input"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <label className="field">
          <span className="field__label">{t('Nova senha')}</span>
          <input
            className="input"
            type="password"
            value={newPassword}
            onChange={(e) => setNew(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
          />
          <span className="field__hint">{t('Pelo menos 8 caracteres.')}</span>
        </label>
        <label className="field">
          <span className="field__label">{t('Repita a nova senha')}</span>
          <input
            className="input"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
        </label>
        <FormMessage error={form.error} ok={form.ok} />
        <div>
          <button type="submit" className="btn btn--primary" disabled={form.busy}>
            {form.busy ? t('Salvando…') : t('Trocar senha')}
          </button>
        </div>
      </form>
    </section>
  );
}

function DeleteAccount() {
  const t = useT();
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const form = useFormStatus();

  async function handleSubmit(e) {
    e.preventDefault();
    const ok = await form.run(() => api('/me', { method: 'DELETE', body: { password } }), null);
    if (ok) logout();
  }

  return (
    <section className="card account-card account-card--danger">
      <h2>{t('Excluir conta')}</h2>
      <p className="small text-2">{t('Apaga sua conta, seu histórico e suas métricas. Não dá para desfazer.')}</p>
      {!open ? (
        <div>
          <button type="button" className="btn btn--secondary" onClick={() => setOpen(true)}>
            {t('Excluir minha conta…')}
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field__label">{t('Confirme com sua senha')}</span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              autoFocus
              required
            />
          </label>
          <FormMessage error={form.error} />
          <div className="row-gap row-gap--sm">
            <button type="submit" className="btn btn--danger" disabled={form.busy}>
              {form.busy ? t('Excluindo…') : t('Excluir definitivamente')}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setOpen(false);
                setPassword('');
              }}
            >
              {t('Cancelar')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

const THEME_CHOICES = [
  ['light', 'Claro'],
  ['dark', 'Escuro'],
  ['system', 'Automático'],
];

function Appearance() {
  const t = useT();
  const { theme, setTheme } = usePreferences();
  return (
    <section className="card account-card">
      <h2>{t('Aparência')}</h2>
      <p className="small text-2">
        {t('A escolha fica salva na sua conta e vale em qualquer aparelho. “Automático” segue o sistema.')}
      </p>
      <div className="theme-options" role="group" aria-label={t('Tema')}>
        {THEME_CHOICES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="theme-option"
            aria-pressed={theme === id}
            onClick={() => setTheme(id)}
          >
            <span className={`theme-option__preview theme-option__preview--${id}`} aria-hidden="true">
              <i />
              <i />
            </span>
            <span className="strong small">{t(label)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

const LANGUAGE_CHOICES = [
  ['pt', 'Português'],
  ['en', 'English'],
];

function LanguageChoice() {
  const t = useT();
  const { language, setLanguage } = usePreferences();
  const form = useFormStatus();
  return (
    <section className="card account-card">
      <h2>{t('Idioma')}</h2>
      <p className="small text-2">
        {t(
          'Muda todos os textos do app e as explicações da correção. O enunciado e o código dos desafios continuam como foram escritos.',
        )}
      </p>
      <div className="segmented" role="group" aria-label={t('Idioma')}>
        {LANGUAGE_CHOICES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={language === id}
            disabled={form.busy}
            onClick={() => form.run(() => setLanguage(id), translate('Idioma salvo.', undefined, id))}
          >
            {label}
          </button>
        ))}
      </div>
      <FormMessage error={form.error} ok={form.ok} />
    </section>
  );
}

function PlanSummary() {
  const t = useT();
  const { premium } = usePreferences();
  return (
    <section className="card account-card">
      <h2>{t('Plano')}</h2>
      {premium.active ? (
        <p className="small text-2">
          {t('Você é')} <strong>{t('Premium')}</strong> ({premium.plan === 'YEARLY' ? t('anual') : t('mensal')}).
        </p>
      ) : (
        <p className="small text-2">{t('Você está no plano gratuito.')}</p>
      )}
      <div>
        <Link to="/premium" className="btn btn--secondary">
          {premium.active ? t('Gerenciar plano') : t('Conhecer o Premium')}
        </Link>
      </div>
    </section>
  );
}

export default function Account() {
  const t = useT();
  return (
    <div className="shell">
      <AppHeader />
      <main className="container page account">
        <h1 className="page-title">{t('Sua conta')}</h1>
        <ProfileForm />
        <Appearance />
        <LanguageChoice />
        <PlanSummary />
        <PasswordForm />
        <DeleteAccount />
      </main>
    </div>
  );
}
