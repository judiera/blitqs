import React, { useEffect, useState } from 'react';
import { fetchWeather, geocode, shortDay, weatherKind, WEATHER_TEXT } from '../utils/weather';
import { formatTime } from '../utils/locale';
import './WeatherWidget.css';

/*
 * Weather: current conditions (icon, temperature, description, humidity, wind, today's min/max)
 * and optionally the next days. Data: Open-Meteo (utils/weather.js), refreshed every few minutes.
 * Location: a city name (geocoded automatically) or explicit latitude / longitude.
 */

// ---------------------------------------------------------------------------
// Icons (SVG, 64×64): readable at any size, no emoji font needed
// ---------------------------------------------------------------------------
const SUN = '#fbbf24';
const CLOUD = '#e2e8f0';
const CLOUD_DARK = '#94a3b8';
const DROP = '#60a5fa';
const BOLT = '#facc15';

const Sun = ({ cx = 32, cy = 32, r = 11 }) => (
  <g>
    <circle cx={cx} cy={cy} r={r} fill={SUN} />
    {[0, 45, 90, 135, 180, 225, 270, 315].map(a => {
      const rad = (a * Math.PI) / 180;
      return (
        <line key={a} x1={cx + Math.cos(rad) * (r + 4)} y1={cy + Math.sin(rad) * (r + 4)}
          x2={cx + Math.cos(rad) * (r + 9)} y2={cy + Math.sin(rad) * (r + 9)}
          stroke={SUN} strokeWidth="3.5" strokeLinecap="round" />
      );
    })}
  </g>
);
const Moon = ({ cx = 32, cy = 30 }) => (
  <path d={`M${cx + 6} ${cy - 14} a14 14 0 1 0 10 22 a11 11 0 1 1 -10 -22z`} fill="#fde68a" />
);
const Cloud = ({ dx = 0, dy = 0, fill = CLOUD, s = 1 }) => (
  <path transform={`translate(${dx} ${dy}) scale(${s})`}
    d="M20 50h26a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0 0 23z" fill={fill} />
);
const Drops = ({ heavy }) => (
  <g stroke={DROP} strokeWidth="3.5" strokeLinecap="round">
    <line x1="24" y1="54" x2="21" y2="61" />
    <line x1="34" y1="54" x2="31" y2="61" />
    {heavy && <line x1="44" y1="54" x2="41" y2="61" />}
  </g>
);

export function WeatherIcon({ kind, isDay = true, size = 64 }) {
  let body;
  switch (kind) {
    case 'clear':
      body = isDay ? <Sun /> : <Moon />;
      break;
    case 'mainlyClear':
    case 'partly':
      body = (
        <>
          {isDay ? <Sun cx={24} cy={24} r={9} /> : <Moon cx={22} cy={22} />}
          <Cloud dx={8} dy={6} s={0.85} />
        </>
      );
      break;
    case 'fog':
      body = (
        <>
          <Cloud dy={-6} fill={CLOUD_DARK} />
          <g stroke={CLOUD} strokeWidth="3.5" strokeLinecap="round">
            <line x1="12" y1="50" x2="52" y2="50" /><line x1="16" y1="57" x2="48" y2="57" />
          </g>
        </>
      );
      break;
    case 'drizzle':
    case 'rain':
    case 'showers':
    case 'heavyRain':
      body = (
        <>
          {kind === 'showers' && isDay && <Sun cx={44} cy={18} r={8} />}
          <Cloud dy={-6} fill={kind === 'drizzle' ? CLOUD : CLOUD_DARK} />
          <Drops heavy={kind === 'heavyRain' || kind === 'showers'} />
        </>
      );
      break;
    case 'snow':
      body = (
        <>
          <Cloud dy={-6} />
          <g fill="#ffffff">
            <circle cx="22" cy="56" r="3" /><circle cx="32" cy="60" r="3" /><circle cx="42" cy="56" r="3" />
          </g>
        </>
      );
      break;
    case 'storm':
      body = (
        <>
          <Cloud dy={-8} fill={CLOUD_DARK} />
          <path d="M33 40 25 53h7l-4 10 12-15h-7l4-8z" fill={BOLT} />
        </>
      );
      break;
    default: // overcast
      body = (
        <>
          <Cloud dx={-6} dy={-6} fill={CLOUD_DARK} s={0.9} />
          <Cloud dx={4} dy={2} />
        </>
      );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="ww-icon">{body}</svg>
  );
}

// ---------------------------------------------------------------------------
// Widget
// ---------------------------------------------------------------------------
const DEMO = {
  current: { temperature_2m: 24.3, weather_code: 2, is_day: 1, relative_humidity_2m: 68, wind_speed_10m: 11 },
  daily: {
    time: ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'],
    weather_code: [2, 61, 95, 1], temperature_2m_max: [28, 26, 25, 29], temperature_2m_min: [17, 17, 16, 18],
  },
};

const toUnit = (c, unit) => (unit === 'F' ? (c * 9) / 5 + 32 : c);

export default function WeatherWidget({
  width = 480, height = 220,
  city = 'Antananarivo', label = '', latitude = '', longitude = '',
  lang = 'fr', unit = 'C', showCity = true, showDetails = true, forecastDays = 3,
  background = '#121a2b', textColor = '#ffffff', mutedColor = '#94a3b8', accent = '#0f5fbf',
  radius = 18, fontScale = 1, refreshMinutes = 15, editMode = false,
}) {
  const t = WEATHER_TEXT[lang] || WEATHER_TEXT.fr;
  const days = Math.max(0, Math.min(6, parseInt(forecastDays, 10) || 0));
  const [state, setState] = useState({ data: null, at: 0, stale: false, error: '', place: '' });

  const lat = parseFloat(latitude);
  const lon = parseFloat(longitude);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const place = hasCoords ? { latitude: lat, longitude: lon, name: '' } : await geocode(city, lang);
        const res = await fetchWeather(place.latitude, place.longitude, { days: days + 1 });
        if (alive) setState({ data: res.data, at: res.at, stale: res.stale, error: '', place: place.name });
      } catch (err) {
        if (alive) setState(prev => ({ ...prev, error: err.message || 'error' }));
      }
    };
    load();
    const id = setInterval(load, Math.max(5, Number(refreshMinutes) || 15) * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, [city, lat, lon, hasCoords, days, lang, refreshMinutes]);

  const data = state.data || (editMode ? DEMO : null);
  const placeName = label || city || state.place;

  const base = { width, height, background, color: textColor, borderRadius: radius };
  if (!data) {
    const u = (Math.min(width, height) / 100) * fontScale;
    return (
      <div className="ww ww-message" style={{ ...base, fontSize: u * 7, color: mutedColor }}>
        {state.error ? t.unavailable : t.loading}
      </div>
    );
  }

  const cur = data.current || {};
  const daily = data.daily || {};
  const kind = weatherKind(cur.weather_code);
  const isDay = cur.is_day !== 0;
  const temp = Math.round(toUnit(cur.temperature_2m, unit));
  const todayMax = daily.temperature_2m_max?.[0];
  const todayMin = daily.temperature_2m_min?.[0];
  const nextDays = (daily.time || []).slice(1, days + 1).map((d, i) => ({
    date: d,
    kind: weatherKind(daily.weather_code[i + 1]),
    max: Math.round(toUnit(daily.temperature_2m_max[i + 1], unit)),
    min: Math.round(toUnit(daily.temperature_2m_min[i + 1], unit)),
  }));

  // Layout: very wide → forecast on the right; otherwise forecast below
  const withForecast = nextDays.length > 0;
  const side = withForecast && width >= height * 2.4;
  const pad = Math.min(width, height) * 0.07;
  const nowW = side ? width * 0.5 : width;
  const nowH = withForecast && !side ? height * 0.58 : height;
  let nu = (Math.min(nowW * 0.6, nowH) / 100) * fontScale; // unit for the "now" block
  let iconSize = Math.min(nowH - pad * 2, nowW * 0.3) * 0.95;
  // Not enough width for icon + temperature + text side by side → text goes under them
  // Text block width ≈ the longest of place name (9u font) and condition (7.5u font)
  const textW = Math.max(
    showCity && placeName ? placeName.length * 9 * 0.58 : 0,
    (t[kind] || '').length * 7.5 * 0.55,
    40,
  ) * nu;
  const needW = iconSize + nu * 34 * 1.7 + textW + pad * 2;
  const stacked = needW > nowW;
  let iu = nu; // unit for the text block (place, condition, details)
  if (stacked) {
    const rowH = (nowH - pad * 2) * (showDetails ? 0.55 : 0.65);
    nu = (Math.min(nowW * 0.55, rowH * 1.25) / 100) * fontScale;
    iconSize = Math.min(rowH, nowW * 0.38);
    // Text sized from the widget width, limited by the height left under the icon row
    const textH = nowH - pad * 2 - rowH;
    iu = Math.min(nowW / 100, textH / (showDetails ? 27 : 16)) * fontScale;
  }
  const sz = stacked
    ? { city: iu * 7.5, cond: iu * 6, details: iu * 4.6, stale: iu * 4 }
    : { city: nu * 9, cond: nu * 7.5, details: nu * 6, stale: nu * 5 };

  return (
    <div className={`ww ${side ? 'is-side' : ''}`} style={{ ...base, padding: pad, gap: pad * 0.8 }}>
      <div
        className={`ww-now ${stacked ? 'is-stacked' : ''}`}
        style={{ gap: stacked ? pad * 0.3 : pad * 0.7, flex: side ? '0 0 auto' : '1 1 auto', width: side ? nowW - pad * 1.4 : '100%' }}
      >
        <div className="ww-main" style={{ gap: pad * 0.6 }}>
          <WeatherIcon kind={kind} isDay={isDay} size={iconSize} />
          <div className="ww-temp" style={{ fontSize: nu * 34 }}>
            {temp}<span className="ww-deg" style={{ color: mutedColor }}>°{unit}</span>
          </div>
        </div>
        <div className="ww-info">
          {showCity && placeName && <div className="ww-city" style={{ fontSize: sz.city }}>{placeName}</div>}
          <div className="ww-cond" style={{ fontSize: sz.cond, color: mutedColor }}>{t[kind]}</div>
          {showDetails && (
            <div className="ww-details" style={{ fontSize: sz.details, color: mutedColor }}>
              {todayMax != null && (
                <span>↑ {Math.round(toUnit(todayMax, unit))}° ↓ {Math.round(toUnit(todayMin, unit))}°</span>
              )}
              <span>{t.humidity} {Math.round(cur.relative_humidity_2m)} %</span>
              <span>{t.wind} {Math.round(cur.wind_speed_10m)} km/h</span>
            </div>
          )}
          {state.stale && (
            <div className="ww-stale" style={{ fontSize: sz.stale, color: mutedColor }}>
              {t.updated} {formatTime(new Date(state.at))}
            </div>
          )}
        </div>
      </div>

      {withForecast && (
        <div
          className="ww-days"
          style={{
            gridTemplateColumns: `repeat(${nextDays.length}, minmax(0, 1fr))`,
            gap: pad * 0.5,
            borderColor: accent,
            ...(side ? { flex: 1, height: '100%', borderLeftWidth: 2, paddingLeft: pad * 0.8 }
              : { height: height - nowH - pad, borderTopWidth: 2, paddingTop: pad * 0.5 }),
          }}
        >
          {nextDays.map(d => {
            const cellH = side ? height - pad * 2 : height - nowH - pad * 1.5;
            const cellW = (side ? width - nowW - pad : width - pad * 2) / nextDays.length;
            const du = (Math.min(cellW, cellH * 0.9) / 100) * fontScale;
            return (
              <div className="ww-day" key={d.date}>
                <div className="ww-day-name" style={{ fontSize: du * 17, color: mutedColor }}>{shortDay(d.date, lang)}</div>
                <WeatherIcon kind={d.kind} isDay size={Math.min(cellW * 0.5, cellH * 0.42)} />
                <div className="ww-day-temps" style={{ fontSize: du * 17 }}>
                  <strong>{d.max}°</strong> <span style={{ color: mutedColor }}>{d.min}°</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
