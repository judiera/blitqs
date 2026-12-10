/*
 * Weather data from Open-Meteo (https://open-meteo.com): free, no API key.
 * - City name → coordinates via the Open-Meteo geocoding API (cached in localStorage).
 * - Results are shared between widgets (memory cache) and kept in localStorage so a screen
 *   that loses Internet keeps showing the last known weather.
 */

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';

/** WMO weather code → condition kind (drives the icon and the text). */
export function weatherKind(code) {
  if (code === 0) return 'clear';
  if (code === 1) return 'mainlyClear';
  if (code === 2) return 'partly';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code === 61 || code === 66) return 'rain';
  if (code === 63 || code === 65 || code === 67) return 'heavyRain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 80 && code <= 82) return 'showers';
  if (code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'overcast';
}

export const WEATHER_TEXT = {
  fr: {
    clear: 'Ciel dégagé', mainlyClear: 'Plutôt ensoleillé', partly: 'Partiellement nuageux', overcast: 'Couvert',
    fog: 'Brouillard', drizzle: 'Bruine', rain: 'Pluie', heavyRain: 'Forte pluie', showers: 'Averses',
    snow: 'Neige', storm: 'Orage',
    humidity: 'Humidité', wind: 'Vent', today: 'Auj.', unavailable: 'Météo indisponible', loading: 'Météo…',
    updated: 'Mis à jour à',
  },
  en: {
    clear: 'Clear sky', mainlyClear: 'Mainly clear', partly: 'Partly cloudy', overcast: 'Overcast',
    fog: 'Fog', drizzle: 'Drizzle', rain: 'Rain', heavyRain: 'Heavy rain', showers: 'Showers',
    snow: 'Snow', storm: 'Thunderstorm',
    humidity: 'Humidity', wind: 'Wind', today: 'Today', unavailable: 'Weather unavailable', loading: 'Weather…',
    updated: 'Updated at',
  },
  mg: {
    clear: 'Mazava ny lanitra', mainlyClear: 'Saika mazava', partly: 'Misy rahona kely', overcast: 'Rakotra rahona',
    fog: 'Zavona', drizzle: 'Erika', rain: 'Orana', heavyRain: 'Orana mivatravatra', showers: 'Orana tsindraindray',
    snow: 'Oram-panala', storm: 'Oram-baratra',
    humidity: 'Hamandoana', wind: 'Rivotra', today: 'Androany', unavailable: 'Tsy misy toetr’andro', loading: 'Toetr’andro…',
    updated: 'Nohavaozina tamin’ny',
  },
};

const MG_SHORT_DAYS = ['Alah.', 'Alats.', 'Tal.', 'Alar.', 'Alak.', 'Zoma', 'Asab.'];

/** Short day name for a 'YYYY-MM-DD' date (local calendar day). */
export function shortDay(isoDate, lang = 'fr') {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (lang === 'mg') return MG_SHORT_DAYS[date.getDay()];
  const s = date.toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'short' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const readStore = (key) => {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
};
const writeStore = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
};

/** City name → { latitude, longitude, name } (cached). */
export async function geocode(city, lang = 'fr') {
  const name = (city || '').trim();
  if (!name) throw new Error('No city');
  const key = `weather:geo:${name.toLowerCase()}`;
  const cached = readStore(key);
  if (cached) return cached;
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(name)}&count=1&language=${lang === 'en' ? 'en' : 'fr'}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
  const data = await res.json();
  const hit = data?.results?.[0];
  if (!hit) throw new Error(`City not found: ${name}`);
  const place = { latitude: hit.latitude, longitude: hit.longitude, name: hit.name, country: hit.country };
  writeStore(key, place);
  return place;
}

const memory = new Map(); // key → { at, data } | in-flight promise

/**
 * Current weather + daily forecast for coordinates.
 * @returns {Promise<{data: object, at: number, stale: boolean}>}
 */
export async function fetchWeather(latitude, longitude, { days = 4, maxAgeMs = 10 * 60 * 1000 } = {}) {
  const key = `weather:data:${Number(latitude).toFixed(2)},${Number(longitude).toFixed(2)}:${days}`;
  const hit = memory.get(key);
  if (hit && !(hit instanceof Promise) && Date.now() - hit.at < maxAgeMs) return { ...hit, stale: false };
  if (hit instanceof Promise) return hit;

  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'temperature_2m,weather_code,is_day,relative_humidity_2m,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: String(Math.max(1, Math.min(8, days))),
  });
  const request = (async () => {
    try {
      const res = await fetch(`${FORECAST_URL}?${params}`);
      if (!res.ok) throw new Error(`Weather HTTP ${res.status}`);
      const data = await res.json();
      const entry = { at: Date.now(), data };
      memory.set(key, entry);
      writeStore(key, entry);
      return { ...entry, stale: false };
    } catch (err) {
      memory.delete(key);
      const saved = readStore(key);
      if (saved) return { ...saved, stale: true }; // offline: last known weather
      throw err;
    }
  })();
  memory.set(key, request);
  return request;
}
