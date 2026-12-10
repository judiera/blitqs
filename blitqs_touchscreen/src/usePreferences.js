import { useEffect, useState } from 'react';
import api, { assetUrl } from './api';
import { DEFAULT_THEME, normalizeTheme, parseLibrary, parseThemeJson } from './theme';

const isHexColor = (value) => /^#[0-9a-f]{6}$/i.test((value || '').trim());

/** Active theme; falls back to the default theme with the older stand-alone brand color, if set. */
const readTheme = (data) => {
  const stored = data.touchscreen_theme ? parseThemeJson(data.touchscreen_theme) : null;
  if (stored) return stored;
  const brand = isHexColor(data.touchscreen_brandColor) ? data.touchscreen_brandColor.trim() : DEFAULT_THEME.colors.brand;
  return normalizeTheme({ ...DEFAULT_THEME, colors: { ...DEFAULT_THEME.colors, brand } });
};

/*
 * Kiosk preferences. The visual design lives in styles.css and is parameterised by the theme
 * (touchscreen_theme, see theme.js); the database also provides names, logo, ticket printing
 * options and the saved theme library (touchscreen_themes).
 *
 * The ~40 older touchscreen_* style keys (fonts, card sizes, nav bar colors, ...) and the old
 * touchscreen_themeCSS are intentionally no longer read: they are left untouched in the database.
 */
export default function usePreferences() {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const loadPreferences = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/sitepreferences');
      const data = res.data || {};
      setPrefs({
        appName: data.touchscreen_appName || 'BLIT QS Touchscreen',
        company: data.company || 'BlitQ Solutions',
        location: data.location || '',
        logo: assetUrl(data.touchscreen_logo) || '/logo.svg',
        logoPath: data.touchscreen_logo || '', // as stored (Settings edits this)
        theme: readTheme(data),
        themeLibrary: parseLibrary(data.touchscreen_themes || '[]'),

        // Optional SMS notification (admin → SMS): the confirm screen offers a phone number field
        smsEnabled: data.sms_enabled === 'true',

        ticketAutoCloseDelay: data.touchscreen_ticketAutoCloseDelay || '5',
        ticketPaperWidth: data.touchscreen_ticketPaperWidth || '88',
        ticketPrinterName: data.touchscreen_ticketPrinterName || '',
        ticketAutoPrint: data.touchscreen_ticketAutoPrint || 'true',
        ticketShowCompany: data.touchscreen_ticketShowCompany || 'true',
        ticketShowSite: data.touchscreen_ticketShowSite || 'true',
        ticketShowDateTime: data.touchscreen_ticketShowDateTime || 'true',
        ticketShowTitle: data.touchscreen_ticketShowTitle || 'true',
        ticketShowNumber: data.touchscreen_ticketShowNumber || 'true',
        ticketShowService: data.touchscreen_ticketShowService || 'true',
        ticketShowThanks: data.touchscreen_ticketShowThanks || 'true',
        ticketThanksText: data.touchscreen_ticketThanksText || 'Thank you for waiting',
        ticketNumberFontSize: data.touchscreen_ticketNumberFontSize || '48',
        ticketTitleFontSize: data.touchscreen_ticketTitleFontSize || '18',
        ticketServiceFontSize: data.touchscreen_ticketServiceFontSize || '20',
        ticketLineSpacing: data.touchscreen_ticketLineSpacing || '1.4',
        ticketCompanyFontSize: data.touchscreen_ticketCompanyFontSize || '14',
        ticketSiteFontSize: data.touchscreen_ticketSiteFontSize || '12',
        ticketDateTimeFontSize: data.touchscreen_ticketDateTimeFontSize || '11',
        ticketThanksFontSize: data.touchscreen_ticketThanksFontSize || '12',
      });
    } catch (e) {
      setError('Preferences load failed');
    } finally {
      setLoading(false);
    }
  };

  // Requires an admin token (PUT /sitepreferences is admin-only).
  // Returns { ok, status } so the caller can tell an expired session from other failures.
  const savePreference = async (key, value, token) => {
    try {
      // Global keys (company, location) are saved without prefix; kiosk keys get "touchscreen_"
      const prefixedKey = (key === 'company' || key === 'location') ? key : `touchscreen_${key}`;
      await api.put(`/sitepreferences/${prefixedKey}`, { value }, {
        headers: token ? { 'x-auth-token': token } : {}
      });
      return { ok: true, status: 200 };
    } catch (e) {
      console.error('Failed to save preference:', e);
      return { ok: false, status: e.response?.status };
    }
  };

  useEffect(() => {
    loadPreferences();
  }, []);

  return { prefs, error, loading, savePreference, reload: loadPreferences };
}
