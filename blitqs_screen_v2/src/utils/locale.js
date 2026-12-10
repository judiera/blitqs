/*
 * Date/time formatting for the display, in French, Malagasy or English.
 * Malagasy names are written out because browser support for 'mg' is unreliable.
 */

const MG_DAYS = ['Alahady', 'Alatsinainy', 'Talata', 'Alarobia', 'Alakamisy', 'Zoma', 'Asabotsy'];
const MG_MONTHS = ['Janoary', 'Febroary', 'Martsa', 'Aprily', 'Mey', 'Jona', 'Jolay', 'Aogositra', 'Septambra', 'Oktobra', 'Novambra', 'Desambra'];

const INTL = { fr: 'fr-FR', en: 'en-GB' };

export const LANG_OPTIONS = [
  { value: 'fr', label: 'Français' },
  { value: 'mg', label: 'Malagasy' },
  { value: 'en', label: 'English' },
];

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function formatTime(date, { seconds = false, hour12 = false } = {}) {
  let h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  let suffix = '';
  if (hour12) {
    suffix = h >= 12 ? ' PM' : ' AM';
    h = h % 12 || 12;
  }
  return `${String(h).padStart(2, '0')}:${m}${seconds ? `:${s}` : ''}${suffix}`;
}

export function dayName(date, lang = 'fr') {
  if (lang === 'mg') return MG_DAYS[date.getDay()];
  return cap(date.toLocaleDateString(INTL[lang] || 'fr-FR', { weekday: 'long' }));
}

export function monthName(date, lang = 'fr') {
  if (lang === 'mg') return MG_MONTHS[date.getMonth()];
  return cap(date.toLocaleDateString(INTL[lang] || 'fr-FR', { month: 'long' }));
}

/** 'long': "Vendredi 4 décembre 2026" · 'short': "04/12/2026" · 'medium': "Ven. 4 déc." */
export function formatDate(date, lang = 'fr', style = 'long') {
  if (style === 'short') {
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
  }
  if (lang === 'mg') {
    const base = `${MG_DAYS[date.getDay()]} ${date.getDate()} ${MG_MONTHS[date.getMonth()]}`;
    return style === 'medium' ? base : `${base} ${date.getFullYear()}`;
  }
  const locale = INTL[lang] || 'fr-FR';
  const opts = style === 'medium'
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
  return cap(date.toLocaleDateString(locale, opts));
}
