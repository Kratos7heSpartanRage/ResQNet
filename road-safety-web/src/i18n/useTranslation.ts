import { useUiStore } from '../store/uiStore';
import { en, type TranslationDict } from './en';
import { hi } from './hi';

const DICTIONARIES: Record<'en' | 'hi', TranslationDict> = { en, hi };

export function useTranslation() {
  const language = useUiStore((s) => s.language);
  const setLanguage = useUiStore((s) => s.setLanguage);
  return {
    t: DICTIONARIES[language],
    language,
    setLanguage,
  };
}
