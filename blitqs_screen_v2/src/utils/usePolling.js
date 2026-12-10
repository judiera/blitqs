import { useEffect, useRef, useState } from 'react';
import api from './api';

/** Poll a public API endpoint; keeps the last good data when a request fails. */
export function usePolling(url, intervalMs = 5000, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const paramsKey = JSON.stringify(params || {});

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await api.get(url, { params: JSON.parse(paramsKey) });
        if (alive) { setData(res.data); setError(null); }
      } catch (err) {
        if (alive) setError(err);
      }
    };
    load();
    const id = intervalMs > 0 ? setInterval(load, intervalMs) : null;
    return () => { alive = false; if (id) clearInterval(id); };
  }, [url, intervalMs, paramsKey]);

  return { data, error };
}

// Services (titles per language), loaded once and shared by all widgets
let servicesPromise = null;
export function useServiceTitles() {
  const [map, setMap] = useState({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    servicesPromise = servicesPromise || api.get('/display/services').then(r => r.data || []).catch(() => { servicesPromise = null; return []; });
    servicesPromise.then(list => {
      if (!mounted.current) return;
      const m = {};
      list.forEach(s => { m[s.serviceCode] = s; });
      setMap(m);
    });
    return () => { mounted.current = false; };
  }, []);
  return map;
}

export const serviceTitle = (service, lang = 'fr') =>
  service ? (service[`title_${lang}`] || service.title_fr || service.title_en || service.description || '') : '';
