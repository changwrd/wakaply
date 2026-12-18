export const locales = ['en','zh','es','fr','ar','he','de','ko','ja'] as const;
export type Locale = typeof locales[number];
export const languages = ['English','简体中文','Español','Français','العربية','עברית','Deutsch','한국어','日本語'];
export const isLocale = (s: string): s is Locale => locales.some(l => l === s);
export const direction = (l: Locale) => l === 'ar' || l === 'he' ? 'rtl' : 'ltr';