import React, { useEffect, useState } from 'react';

/*
 * Service icons, colors and images: SAME rules as the kiosk
 * (blitqs_touchscreen/src/components/Icons.js). Keep both files in sync so the
 * admin preview matches what customers see.
 *
 * service.picturePath:
 *   ''                -> automatic icon (keyword match on the titles)
 *   'icon:<name>'     -> built-in icon
 *   '/gallery/<file>' -> uploaded image served by the backend
 *   'http(s)://...'   -> external image
 * service.pictureColor: '#4caf50' (editor default) means "automatic" palette color.
 */

const PATHS = {
  phone: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></>,
  wifi: <><path d="M2.5 9a14 14 0 0 1 19 0" /><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" /><path d="M8.7 16a5 5 0 0 1 6.6 0" /><circle cx="12" cy="19.3" r="1" fill="currentColor" /></>,
  sim: <><path d="M7 2.5h7.5L19 7v12.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z" /><rect x="8.5" y="11" width="7" height="7" rx="1" /><path d="M12 11v7M8.5 14.5h7" /></>,
  wallet: <><path d="M4 7.5h14.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5.5A2.5 2.5 0 0 1 3 18V6a2.5 2.5 0 0 1 2.5-2.5H16v4" /><path d="M16.5 14h1" /></>,
  headset: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="13.5" width="4.5" height="6" rx="1.5" /><rect x="16.5" y="13.5" width="4.5" height="6" rx="1.5" /><path d="M19 19.5a3.5 3.5 0 0 1-3.5 2.5H13" /></>,
  card: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 9.5h19" /><path d="M6.5 15h4" /></>,
  bank: <><path d="M3 9.5 12 4l9 5.5" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8" /><path d="M3 20.5h18" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>,
  transfer: <><path d="M4 8h14l-3.5-3.5" /><path d="M20 16H6l3.5 3.5" /></>,
  cash: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.8" /><path d="M6 9.5v5M18 9.5v5" /></>,
  document: <><path d="M6.5 2.5h8l4.5 4.5v13a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1.5-1.5Z" /><path d="M14 2.5V7h4.5" /><path d="M8.5 12h7M8.5 15.5h7M8.5 19h4" /></>,
  medical: <><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></>,
  lab: <><path d="M9 3h6" /><path d="M10.5 3v6L5.2 18.8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.3-2.2L13.5 9V3" /><path d="M7.5 15h9" /></>,
  pill: <><path d="M4.9 12.4 12.4 4.9a4.6 4.6 0 0 1 6.7 6.7l-7.5 7.5a4.6 4.6 0 0 1-6.7-6.7Z" /><path d="m8.6 8.6 6.8 6.8" /></>,
  plane: <><path d="M21 15.5v-1.8l-7.5-4.7V4.5a1.5 1.5 0 0 0-3 0V9L3 13.7v1.8l7.5-2.3V18l-2 1.5V21l3.5-1 3.5 1v-1.5l-2-1.5v-4.8Z" /></>,
  luggage: <><rect x="5" y="7" width="14" height="13" rx="2" /><path d="M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7" /><path d="M9 11v5M15 11v5" /><path d="M8 20v1.5M16 20v1.5" /></>,
  idcard: <><rect x="2.5" y="5" width="19" height="14" rx="2" /><circle cx="8.5" cy="11" r="2" /><path d="M5.5 16a3 3 0 0 1 6 0" /><path d="M14 10h4.5M14 13.5h4.5" /></>,
  building: <><path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V21" /><path d="M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5V21" /><path d="M2.5 21h19" /><path d="M8 8h3M8 11.5h3M8 15h3" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 9.5h17" /><path d="M8 3v4M16 3v4" /><path d="M8 13.5h2M14 13.5h2M8 17h2" /></>,
  info: <><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></>,
  ticket: <><path d="M3.5 7.5a2 2 0 0 0 2-2h13a2 2 0 0 0 2 2v2.5a2 2 0 0 0 0 4v2.5a2 2 0 0 0-2 2h-13a2 2 0 0 0-2-2V14a2 2 0 0 0 0-4Z" /><path d="M14.5 6v12" strokeDasharray="2 2" /></>,
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
};

export const SERVICE_ICONS = [
  { name: 'phone', label: 'Mobile' },
  { name: 'wifi', label: 'Internet' },
  { name: 'sim', label: 'SIM card' },
  { name: 'wallet', label: 'Wallet' },
  { name: 'cash', label: 'Cash' },
  { name: 'transfer', label: 'Transfer' },
  { name: 'card', label: 'Bank card' },
  { name: 'bank', label: 'Bank / loan' },
  { name: 'user', label: 'Account' },
  { name: 'headset', label: 'Customer service' },
  { name: 'info', label: 'Information' },
  { name: 'document', label: 'Documents' },
  { name: 'idcard', label: 'ID / passport' },
  { name: 'building', label: 'Public office' },
  { name: 'calendar', label: 'Appointment' },
  { name: 'medical', label: 'Medical' },
  { name: 'lab', label: 'Laboratory' },
  { name: 'pill', label: 'Pharmacy' },
  { name: 'plane', label: 'Flight' },
  { name: 'luggage', label: 'Baggage' },
  { name: 'ticket', label: 'Ticket' },
  { name: 'grid', label: 'Category' },
];

export const PALETTE = ['#2563eb', '#0d9488', '#7c3aed', '#ea580c', '#db2777', '#0891b2', '#16a34a', '#c2410c', '#4f46e5', '#be123c'];
export const AUTO_COLOR = '#4caf50';

export const SvgIcon = ({ name, size = 24, strokeWidth = 1.8 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {PATHS[name] || PATHS.ticket}
  </svg>
);

const RULES = [
  [/internet|wifi|wi-fi|data|forfait|bundle/, 'wifi'],
  [/\bsim\b|puce/, 'sim'],
  [/recharge|mobile|t[ée]l[ée]phone|phone|airtime|cr[ée]dit/, 'phone'],
  [/money|mvola|orange money|portefeuille|wallet/, 'wallet'],
  [/virement|transfert|transfer|envoi/, 'transfer'],
  [/retrait|d[ée]p[oô]t|esp[èe]ces|cash|caisse|withdraw|deposit|vola/, 'cash'],
  [/carte|card|visa|mastercard/, 'card'],
  [/compte|account|kaonty|ouverture/, 'user'],
  [/pr[êe]t|cr[ée]dit|loan|banque|bank/, 'bank'],
  [/client|assistance|support|aide|help|r[ée]clamation|fanampiana/, 'headset'],
  [/info|renseignement|question|accueil/, 'info'],
  [/dossier|document|papier|attestation|relev[ée]|statement/, 'document'],
  [/urgence|emergency|m[ée]decin|doctor|consultation|p[ée]diatr|cardio|dentaire|dental|gyn[ée]co|maternit|h[ôo]pital|hospital|fitsaboana|dokotera/, 'medical'],
  [/laboratoire|laboratory|analyse|pr[ée]l[èe]vement|sampling|sang|blood|r[ée]sultat|result/, 'lab'],
  [/pharmacie|pharmacy|m[ée]dicament|medicine|fanafody/, 'pill'],
  [/vol\b|flight|enregistrement|check-in|embarquement|boarding|avion|fiaramanidina/, 'plane'],
  [/bagage|baggage|luggage|valise|entana/, 'luggage'],
  [/passeport|passport|identit|\bcin\b|kara-panondro|visa d|permis|license/, 'idcard'],
  [/mairie|commune|[ée]tat civil|municipal|administration|kaominina/, 'building'],
  [/rendez-vous|appointment|r[ée]servation|booking|fotoana/, 'calendar'],
];

/** Icon the kiosk shows when the picture is on "automatic". */
export const autoIconFor = (service, isFolder = false) => {
  const text = [
    service.titleFR, service.titleMG, service.titleEN,
    service.title_fr, service.title_mg, service.title_en,
    service.descriptionFR, service.descriptionEN,
    service.description_fr, service.description_en, service.description,
  ].filter(Boolean).join(' ').toLowerCase();
  for (const [pattern, icon] of RULES) if (pattern.test(text)) return icon;
  return isFolder ? 'grid' : 'ticket';
};

export const iconFor = (service, isFolder = false) => {
  const picked = /^icon:([a-z]+)$/i.exec(service.picturePath || '');
  if (picked && PATHS[picked[1]]) return picked[1];
  return autoIconFor(service, isFolder);
};

export const isAutoColor = (color) => !color || color.toLowerCase().slice(0, 7) === AUTO_COLOR;

/** Tile color the kiosk uses. */
export const colorFor = (service) => {
  const color = (service.pictureColor || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(color) && !isAutoColor(color)) return color.slice(0, 7);
  return PALETTE[Math.abs(Number(service.serviceCode) || 0) % PALETTE.length];
};

export const imageUrlFor = (picturePath, apiBase) => {
  const p = (picturePath || '').trim();
  if (/^https?:\/\//i.test(p)) return p;
  if (p.startsWith('/gallery/')) return `${apiBase}${p}`;
  return null;
};

/** Colored chip with the service icon or image, as on the kiosk. */
export const ServiceChip = ({ service, apiBase, size = 32, isFolder = false }) => {
  const src = imageUrlFor(service.picturePath, apiBase);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const color = colorFor(service);
  return (
    <span
      className="svc-chip"
      style={{
        width: size,
        height: size,
        color,
        background: `color-mix(in srgb, ${color} 16%, var(--bg-primary))`,
        borderRadius: Math.round(size * 0.28),
      }}
    >
      {src && !failed
        ? <img src={src} alt="" onError={() => setFailed(true)} />
        : <SvgIcon name={iconFor(service, isFolder)} size={Math.round(size * 0.56)} strokeWidth={1.8} />}
    </span>
  );
};
