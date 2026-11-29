import { useT } from '../i18n/index.jsx';
import { usePreferences } from '../state/PreferencesContext.jsx';
import { MoonIcon, SunIcon } from './Icons.jsx';

// Alterna entre claro e escuro. A opção "automático" fica em Conta → Aparência.
export default function ThemeToggle() {
  const { resolved, setTheme } = usePreferences();
  const t = useT();
  const toDark = resolved !== 'dark';
  return (
    <button
      type="button"
      className="icon-btn theme-toggle"
      onClick={() => setTheme(toDark ? 'dark' : 'light')}
      title={toDark ? t('Tema escuro') : t('Tema claro')}
      aria-label={toDark ? t('Mudar para o tema escuro') : t('Mudar para o tema claro')}
    >
      {toDark ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
