import { useEffect, useState } from 'react';
import api, { assetUrl } from './api';
import appBuild from './appBuild';

/**
 * Branding used by the admin shell and the start page.
 * Only `company`, `location` and `logo` are stored in the site preferences
 * (edited on the Preferences page); name, version and build number come from src/buildInfo.json.
 */
export default function usePreferences() {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/sitepreferences');
        const data = res.data || {};
        setPrefs({
          appName: process.env.REACT_APP_APP_NAME || appBuild.name,
          version: appBuild.version,
          build: appBuild.build,
          company: data.company || process.env.REACT_APP_COMPANY_NAME || '',
          location: data.location || '',
          logo: assetUrl(data.logo) || process.env.REACT_APP_LOGO_URL || '/logo.svg',
        });
      } catch (e) {
        setError('Preferences load failed');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return { prefs, error, loading };
}
