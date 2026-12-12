// Переводчик: RU по умолчанию, переключение RU/EN.
import { ru } from './i18n-ru';
import { en } from './i18n-en';

export type Lang = 'ru' | 'en';

const dicts: Record<Lang, Record<string, string>> = { ru, en };

export function translate(lang: Lang, key: string, params?: Record<string, string | number>): string {
  const dict = dicts[lang] ?? ru;
  let text = dict[key] ?? ru[key] ?? key;
  if (params) {
    for (const k of Object.keys(params)) {
      text = text.split('{' + k + '}').join(String(params[k]));
    }
  }
  return text;
}