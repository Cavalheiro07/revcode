import { useT } from '../i18n/index.jsx';
import { usePreferences } from '../state/PreferencesContext.jsx';

// Alterna o idioma de toda a interface entre português e inglês.
export default function LanguageToggle() {
  const { language, setLanguage } = usePreferences();
  const t = useT();
  const next = language === 'en' ? 'pt' : 'en';
  return (
    <button
      type="button"
      className="icon-btn lang-toggle"
      onClick={() => setLanguage(next)}
      title={language === 'en' ? t('Mudar o idioma para português') : t('Mudar o idioma para inglês')}
      aria-label={language === 'en' ? t('Mudar o idioma para português') : t('Mudar o idioma para inglês')}
    >
      {language === 'en' ? 'EN' : 'PT'}
    </button>
  );
}
