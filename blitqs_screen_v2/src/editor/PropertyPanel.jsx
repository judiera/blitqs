import React, { useEffect, useState } from 'react';
import api from '../utils/api';
import { getPath, setPath } from '../widgets/registry';
import { assetUrl } from '../utils/assets';

const HEX = /^#[0-9a-f]{6}$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;

// Images available on the server (gallery + media library), loaded once
let imagesPromise = null;
function useServerImages() {
  const [images, setImages] = useState([]);
  useEffect(() => {
    imagesPromise = imagesPromise || Promise.all([
      api.get('/media-api/gallery/list').then(r => r.data || []).catch(() => []),
      api.get('/media-api/list').then(r => r.data || []).catch(() => []),
    ]).then(([gallery, media]) => [...gallery, ...media]
      .map(f => ({ url: f.url || (f.filename ? `/media/${f.filename}` : ''), name: f.filename || f.url }))
      .filter(f => f.url && IMAGE_EXT.test(f.url)));
    imagesPromise.then(setImages);
  }, []);
  return images;
}

function ColorField({ field, value, onChange }) {
  const isAuto = value === null || value === undefined;
  const isTransparent = value === 'transparent';
  const hex = HEX.test(value || '') ? value : '#000000';
  return (
    <div className="pp-color">
      {!isAuto && !isTransparent && HEX.test(value || '') && (
        <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} />
      )}
      {!isAuto && !isTransparent && (
        <input className="pp-input pp-mono" type="text" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      {field.allowAuto && (
        <label className="pp-chip">
          <input type="checkbox" checked={isAuto} onChange={(e) => onChange(e.target.checked ? null : hex)} /> Auto
        </label>
      )}
      {field.allowTransparent && (
        <label className="pp-chip">
          <input type="checkbox" checked={isTransparent} onChange={(e) => onChange(e.target.checked ? 'transparent' : '#000000')} /> Transparent
        </label>
      )}
    </div>
  );
}

function ImageField({ value, onChange }) {
  const images = useServerImages();
  return (
    <div className="pp-image">
      <input className="pp-input" type="text" value={value || ''} placeholder="/gallery/logo.png or https://…" onChange={(e) => onChange(e.target.value)} />
      {images.length > 0 && (
        <div className="pp-image-grid">
          {images.map(img => (
            <button key={img.url} type="button" title={img.name}
              className={`pp-thumb ${value === img.url ? 'active' : ''}`} onClick={() => onChange(img.url)}>
              <img src={assetUrl(img.url)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ field, props, onChange }) {
  const value = getPath(props, field.key);
  const set = (v) => onChange(setPath(props, field.key, v));
  let control;
  switch (field.type) {
    case 'textarea':
      control = <textarea className="pp-input" rows={3} value={value ?? ''} onChange={(e) => set(e.target.value)} />;
      break;
    case 'number':
      control = (
        <div className="pp-inline">
          <input className="pp-input" type="number" value={value ?? ''} min={field.min} max={field.max} step={field.step || 1}
            onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))} />
          {field.unit && <span className="pp-unit">{field.unit}</span>}
        </div>
      );
      break;
    case 'range':
      control = (
        <div className="pp-inline">
          <input type="range" value={value ?? field.min ?? 0} min={field.min} max={field.max} step={field.step || 1}
            onChange={(e) => set(Number(e.target.value))} />
          <span className="pp-value">{value}{field.unit || ''}</span>
        </div>
      );
      break;
    case 'toggle':
      control = (
        <label className="pp-switch">
          <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} />
          <span />
        </label>
      );
      break;
    case 'select': {
      // options: a list, or a function of the widget props (lists that depend on the PC, e.g. installed voices)
      const options = typeof field.options === 'function' ? field.options(props) : field.options;
      control = (
        <select className="pp-input" value={value ?? ''} onChange={(e) => {
          const raw = e.target.value;
          const opt = options.find(o => String(o.value) === raw);
          set(opt ? opt.value : raw);
        }}>
          {options.map(o => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
        </select>
      );
      break;
    }
    case 'color':
      control = <ColorField field={field} value={value} onChange={set} />;
      break;
    case 'image':
      control = <ImageField value={value} onChange={set} />;
      break;
    case 'action':
      control = (
        <button type="button" className="pp-action" onClick={() => field.run(props)}>
          {field.buttonLabel || field.label}
        </button>
      );
      break;
    default:
      control = <input className="pp-input" type="text" value={value ?? ''} placeholder={field.placeholder} onChange={(e) => set(e.target.value)} />;
  }
  const inlineLabel = field.type === 'toggle';
  return (
    <div className={`pp-field ${inlineLabel ? 'pp-field-inline' : ''}`}>
      <span className="pp-label">{field.label}</span>
      {control}
      {field.help && <small className="pp-help">{field.help}</small>}
    </div>
  );
}

const RESOLUTIONS = [
  ['1920x1080', 'Full HD landscape · 1920×1080'],
  ['1080x1920', 'Full HD portrait · 1080×1920'],
  ['1280x720', 'HD landscape · 1280×720'],
  ['1366x768', 'Laptop · 1366×768'],
  ['3840x2160', '4K landscape · 3840×2160'],
  ['2160x3840', '4K portrait · 2160×3840'],
];

/** Design resolution of the screen. The live screen scales this design to fill the display. */
function ScreenSizeField({ screen }) {
  const [rescale, setRescale] = useState(true);
  const [draft, setDraft] = useState(null);
  const current = `${screen.width}x${screen.height}`;
  const preset = RESOLUTIONS.some(([v]) => v === current) ? current : 'custom';
  const apply = (w, h) => screen.onSize(w, h, rescale);
  const commitDraft = () => {
    if (draft) apply(draft.w, draft.h);
    setDraft(null);
  };
  const w = draft?.w ?? screen.width;
  const h = draft?.h ?? screen.height;
  return (
    <>
      <div className="pp-field">
        <label className="pp-label">Resolution</label>
        <select
          className="pp-input"
          value={preset}
          onChange={(e) => {
            if (e.target.value === 'custom') return;
            const [nw, nh] = e.target.value.split('x').map(Number);
            apply(nw, nh);
          }}
        >
          {RESOLUTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          <option value="custom">Custom…</option>
        </select>
      </div>
      <div className="pp-field pp-size-row">
        <input className="pp-input" type="number" min="320" max="7680" value={w} aria-label="Width"
          onChange={(e) => setDraft({ w: e.target.value, h })} onBlur={commitDraft}
          onKeyDown={(e) => e.key === 'Enter' && commitDraft()} />
        <span>×</span>
        <input className="pp-input" type="number" min="240" max="7680" value={h} aria-label="Height"
          onChange={(e) => setDraft({ w, h: e.target.value })} onBlur={commitDraft}
          onKeyDown={(e) => e.key === 'Enter' && commitDraft()} />
      </div>
      <button type="button" className="pp-btn pp-btn-block" onClick={() => apply(window.innerWidth, window.innerHeight)}
        title="Use the size of this browser window (open the editor on the display itself)">
        Match this window ({window.innerWidth}×{window.innerHeight})
      </button>
      <label className="pp-check">
        <input type="checkbox" checked={rescale} onChange={(e) => setRescale(e.target.checked)} />
        Scale widgets with the resolution
      </label>
      <p className="pp-hint">The live screen always fills the display: this design is scaled to fit it.</p>
    </>
  );
}

export default function PropertyPanel({ widget, def, onChange, onDuplicate, onRemove, onFront, onBack, onClose, screen }) {
  const [collapsed, setCollapsed] = useState({});
  if (!widget || !def) {
    return (
      <aside className="pp">
        <div className="pp-empty">
          <strong>No widget selected</strong>
          <p>Click a widget on the screen to edit it, or add one from the toolbar.</p>
          <p className="pp-keys">Shortcuts: arrows move (Shift = 10px) · Del delete · Ctrl+D duplicate · Ctrl+Z undo · Esc deselect</p>
        </div>
        {screen && (
          <section className="pp-group">
            <h4>Screen</h4>
            <Field
              field={{ key: 'canvasBg', label: 'Background color', type: 'color' }}
              props={{ canvasBg: screen.canvasBg }}
              onChange={(next) => screen.onCanvasBg(next.canvasBg)}
            />
            {screen.onSize && <ScreenSizeField screen={screen} />}
          </section>
        )}
      </aside>
    );
  }

  const p = widget.props;
  const geometryFields = def.unframed ? [] : [
    { key: 'x', label: 'X', type: 'number', unit: 'px' },
    { key: 'y', label: 'Y', type: 'number', unit: 'px' },
    { key: 'width', label: 'Width', type: 'number', min: 24, unit: 'px' },
    { key: 'height', label: 'Height', type: 'number', min: 24, unit: 'px' },
  ];

  return (
    <aside className="pp">
      <header className="pp-head">
        <span className="pp-icon">{def.icon}</span>
        <div className="pp-title">
          <strong>{def.label}</strong>
          <small>{def.description}</small>
        </div>
        <button type="button" className="pp-close" onClick={onClose} title="Deselect (Esc)">✕</button>
      </header>

      <div className="pp-actions">
        <button type="button" onClick={onDuplicate} title="Ctrl+D">Duplicate</button>
        <button type="button" onClick={onFront} title="Bring to front">Front</button>
        <button type="button" onClick={onBack} title="Send to back">Back</button>
        <button type="button" className="pp-danger" onClick={onRemove} title="Del">Delete</button>
      </div>

      <div className="pp-body">
        {geometryFields.length > 0 && (
          <section className="pp-group">
            <h4>Position & size</h4>
            <div className="pp-geometry">
              {geometryFields.map(f => <Field key={f.key} field={f} props={p} onChange={onChange} />)}
            </div>
          </section>
        )}
        {(def.groups || []).map(group => {
          const fields = group.fields.filter(f => !f.showIf || f.showIf(p));
          if (!fields.length) return null;
          const isCollapsed = collapsed[group.title];
          return (
            <section key={group.title} className="pp-group">
              <h4>
                <button type="button" onClick={() => setCollapsed(c => ({ ...c, [group.title]: !c[group.title] }))}>
                  <span className={`pp-caret ${isCollapsed ? '' : 'open'}`}>▸</span>{group.title}
                </button>
              </h4>
              {!isCollapsed && fields.map(f => <Field key={f.key} field={f} props={p} onChange={onChange} />)}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
