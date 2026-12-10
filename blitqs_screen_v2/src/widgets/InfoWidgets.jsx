import React, { useEffect, useState } from 'react';
import { usePolling } from '../utils/usePolling';
import { formatDate, formatTime } from '../utils/locale';
import { assetUrl } from '../utils/assets';
import './InfoWidgets.css';

const unitOf = (width, height, scale = 1) => (Math.min(width, height) / 100) * scale;


// ---------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------
export function ClockWidget({
  width = 360, height = 160,
  lang = 'fr', showSeconds = false, hour12 = false, showDate = true, dateStyle = 'long',
  align = 'center', color = '#ffffff', mutedColor = 'rgba(255,255,255,0.75)',
  background = 'transparent', radius = 0, fontScale = 1,
}) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const timeText = formatTime(now, { seconds: showSeconds, hour12 });
  const dateText = showDate ? formatDate(now, lang, dateStyle) : '';
  // Time takes ~60% of the height (less without date), limited by the width
  const timeSize = Math.min(height * (showDate ? 0.55 : 0.8), (width / Math.max(4, timeText.length)) * 1.7) * fontScale;
  const dateSize = Math.min(timeSize * 0.36, (width / Math.max(8, dateText.length)) * 1.8);
  return (
    <div className="iw iw-clock" style={{ width, height, background, borderRadius: radius, alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center', textAlign: align, color }}>
      <div className="iw-clock-time" style={{ fontSize: timeSize }}>{timeText}</div>
      {showDate && <div className="iw-clock-date" style={{ fontSize: dateSize, color: mutedColor }}>{dateText}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Image / logo
// ---------------------------------------------------------------------------
export function ImageWidget({
  width = 300, height = 200,
  src = '', fit = 'contain', background = 'transparent', radius = 0, padding = 0, opacity = 1,
  editMode = false,
}) {
  const url = assetUrl(src);
  // Remember which URL failed, so a new URL is tried again without resetting state in an effect
  const [failedUrl, setFailedUrl] = useState(null);
  const failed = failedUrl === url;
  return (
    <div className="iw iw-image" style={{ width, height, background, borderRadius: radius, padding, opacity }}>
      {url && !failed ? (
        <img src={url} alt="" draggable="false" style={{ objectFit: fit }} onError={() => setFailedUrl(url)} />
      ) : editMode ? (
        <div className="iw-placeholder">{failed ? 'Image introuvable' : 'Choisir une image dans les propriétés'}</div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Queue stats: people waiting (and optionally served today)
// ---------------------------------------------------------------------------
export function QueueStatsWidget({
  width = 320, height = 200,
  label = 'Personnes en attente', servedLabel = 'Servis aujourd’hui', showServed = false,
  accent = '#0f5fbf', background = '#121a2b', textColor = '#ffffff', mutedColor = '#94a3b8',
  radius = 18, fontScale = 1, refreshInterval = 5000,
}) {
  const { data } = usePolling('/display/tickets/count', refreshInterval);
  const waiting = data?.waiting ?? '—';
  const served = data?.completed ?? '—';
  const u = unitOf(width, height, fontScale);
  return (
    <div className="iw iw-stats" style={{ width, height, background, borderRadius: radius, color: textColor, gap: u * 6 }}>
      <div className="iw-stat">
        <div className="iw-stat-value" style={{ fontSize: u * 34 }}>{waiting}</div>
        <div className="iw-stat-label" style={{ fontSize: u * 8, color: mutedColor }}>{label}</div>
      </div>
      {showServed && (
        <div className="iw-stat">
          <div className="iw-stat-value" style={{ fontSize: u * 34 }}>{served}</div>
          <div className="iw-stat-label" style={{ fontSize: u * 8, color: mutedColor }}>{servedLabel}</div>
        </div>
      )}
      <div className="iw-stat-bar" style={{ background: accent }} />
    </div>
  );
}
