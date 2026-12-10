import api from './api';

/** Resolve a gallery/media path against the backend (the display runs on another port). */
export const assetUrl = (src) => {
  const p = (src || '').trim();
  if (!p) return '';
  if (/^(https?:|data:|blob:)/i.test(p)) return p;
  return `${api.defaults.baseURL}${p.startsWith('/') ? '' : '/'}${p}`;
};
