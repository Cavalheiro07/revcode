import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogoMark } from '../components/Icons.jsx';
import LanguageToggle from '../components/LanguageToggle.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import CodeText from '../components/CodeText.jsx';
import { FormMessage } from '../components/Status.jsx';
import { CATEGORIES, categoryLabel } from '../data/categories.js';
import { codeLines } from '../lib/format.js';
import { useAuth } from '../state/AuthContext.jsx';
import { useT } from '../i18n/index.jsx';

// Exemplo fixo da vitrine (não é um desafio real da API).
const SAMPLE = {
  file: 'seguranca.py',
  code: `S = input()
for i in range(9):
    hikaku = str(i) + str(i)
    # print(hikaku)
    if (hikaku in S) == True:
        result = "Bad"
        break
    else:
        result = "Good"
print(result)`,
  marks: new Map([
    [1, 'nome_generico'],
    [4, 'comentario_ruim'],
    [5, 'condicional_confusa'],
  ]),
};

const STEPS = [
  ['Leia o código do dia', 'Um trecho curto de Python, com um contexto de uma linha. Ele funciona e passa nos testes.'],
  ['Aponte linha e motivo', 'Clique na linha com problema e diga de que tipo ele é. Marcar tudo custa pontos.'],
  ['Entenda a correção', 'Cada problema vem com a explicação. Sua evolução por categoria fica no histórico.'],
];

function AuthCard({ mode, setMode, firstFieldRef }) {
  const t = useT();
  const { login, register, notice } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const isRegister = mode === 'register';

  function switchMode(next) {
    setMode(next);
    setError(null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (isRegister && password.length < 8) {
      setError(t('A senha precisa ter pelo menos 8 caracteres.'));
      return;
    }
    setBusy(true);
    try {
      if (isRegister) await register(name.trim(), email.trim(), password);
      else await login(email.trim(), password);
      // o redirecionamento para /hoje acontece sozinho quando o token entra
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section className="card card--feature auth-card" id="entrar" aria-label={t('Entrar ou criar conta')}>
      <div className="segmented" role="group" aria-label={t('Escolha')}>
        <button type="button" aria-pressed={!isRegister} onClick={() => switchMode('login')}>
          {t('Entrar')}
        </button>
        <button type="button" aria-pressed={isRegister} onClick={() => switchMode('register')}>
          {t('Criar conta')}
        </button>
      </div>
      <h2>{isRegister ? t('Crie sua conta') : t('Bem-vindo de volta')}</h2>
      {notice && !error && <FormMessage error={notice} />}

      <form className="form" onSubmit={handleSubmit}>
        {isRegister && (
          <label className="field">
            <span className="field__label">{t('Nome')}</span>
            <input
              ref={firstFieldRef}
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              maxLength={80}
              required
            />
          </label>
        )}
        <label className="field">
          <span className="field__label">{t('E-mail')}</span>
          <input
            ref={isRegister ? undefined : firstFieldRef}
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label className="field">
          <span className="field__label">{t('Senha')}</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            minLength={isRegister ? 8 : undefined}
            maxLength={72}
            required
          />
          {isRegister && <span className="field__hint">{t('Pelo menos 8 caracteres.')}</span>}
        </label>
        <FormMessage error={error} />
        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy}>
          {busy ? t('Aguarde…') : isRegister ? t('Criar conta') : t('Entrar')}
        </button>
      </form>
    </section>
  );
}

export default function Landing() {
  const t = useT();
  const [mode, setMode] = useState('login');
  const firstFieldRef = useRef(null);

  // Os botões do cabeçalho só escolhem o formulário e levam até ele.
  function openForm(next) {
    setMode(next);
    document.getElementById('entrar')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => firstFieldRef.current?.focus(), 0);
  }

  return (
    <div className="shell">
      <header className="app-header">
        <div className="container app-header__inner">
          <Link to="/" className="brand">
            <LogoMark />
            <span className="brand__name">{t('RevCode')}</span>
          </Link>
          <div className="row-gap">
            <LanguageToggle />
            <ThemeToggle />
            <button type="button" className="btn btn--secondary" onClick={() => openForm('login')}>
              {t('Entrar')}
            </button>
            <button type="button" className="btn btn--primary" onClick={() => openForm('register')}>
              {t('Criar conta')}
            </button>
          </div>
        </div>
      </header>

      <main className="container landing">
        <section className="hero">
          <div className="hero__copy">
            <span className="pill pill--yellow hero__pill">{t('Code review em Python · 5 min por dia')}</span>
            <h1 className="hero__title">{t('Ache os problemas no código antes que eles cheguem ao PR.')}</h1>
            <p className="hero__lead">
              {t(
                'Um ou dois desafios por dia. Cada trecho funciona, mas esconde de 3 a 6 problemas de legibilidade. Aponte a linha e diga o que está errado: acerto soma ponto, chute desconta.',
              )}
            </p>
            <div className="hero__perks">
              <span>{t('✓ Gratuito')}</span>
              <span>{t('✓ Correção na hora')}</span>
              <span>{t('✓ Streak e evolução por categoria')}</span>
            </div>
          </div>

          <div className="hero__visual">
            <AuthCard mode={mode} setMode={setMode} firstFieldRef={firstFieldRef} />
          </div>
        </section>

        <section className="stack">
          <div className="eyebrow">{t('Como funciona')}</div>
          <div className="steps">
            {STEPS.map(([title, text], i) => (
              <div key={title} className="card step">
                <span className="step__no">{String(i + 1).padStart(2, '0')}</span>
                <h3>{t(title)}</h3>
                <p>{t(text)}</p>
              </div>
            ))}
          </div>
          <div className="code code--floating">
            <div className="code__bar">
              <span className="code__dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="mono">{SAMPLE.file}</span>
              <span>{t('{n} problemas encontrados', { n: SAMPLE.marks.size })}</span>
            </div>
            <div className="code__body code__body--scroll">
              {codeLines(SAMPLE.code).map((line, i) => {
                const cat = SAMPLE.marks.get(i + 1);
                return (
                  <div key={i} className={`code-row${cat ? ' code-row--marked' : ''}`}>
                    <span className="code-row__no">{i + 1}</span>
                    <CodeText line={line} />
                    {cat && <span className="tag tag--marker">{categoryLabel(cat).toLowerCase()}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="card topics">
          <div className="topics__head">
            <div className="eyebrow">{t('O que você vai treinar')}</div>
            <h2>{t('10 tipos de problema que aparecem em toda revisão')}</h2>
          </div>
          <div className="topics__list">
            {CATEGORIES.map((c) => (
              <span key={c.id} className="pill">
                {categoryLabel(c.id)}
              </span>
            ))}
          </div>
        </section>
      </main>

      <footer className="footer">{t('RevCode · Projeto Integrador VI · Engenharia de Software · 2026')}</footer>
    </div>
  );
}
