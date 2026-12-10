import React, { useState } from 'react';
import TicketPreview from './TicketPreview';
import './Settings.css';

function Settings({ prefs, onSave, onSaved, onClose, onOpenAppearance }) {
  const [activeTab, setActiveTab] = useState('general');
  const [formData, setFormData] = useState({
    appName: prefs?.appName || '',
    company: prefs?.company || '',
    location: prefs?.location || '',
    logo: prefs?.logoPath ?? prefs?.logo ?? '',

    // Ticket Settings (Keeping these as they define content/logic)
    ticketPaperWidth: prefs?.ticketPaperWidth || '88',
    ticketAutoPrint: prefs?.ticketAutoPrint || 'true',
    ticketShowCompany: prefs?.ticketShowCompany || 'true',
    ticketShowSite: prefs?.ticketShowSite || 'true',
    ticketShowDateTime: prefs?.ticketShowDateTime || 'true',
    ticketShowTitle: prefs?.ticketShowTitle || 'true',
    ticketShowNumber: prefs?.ticketShowNumber || 'true',
    ticketShowService: prefs?.ticketShowService || 'true',
    ticketShowThanks: prefs?.ticketShowThanks || 'true',
    ticketThanksText: prefs?.ticketThanksText || 'Thank you for waiting',
  });

  const [saving, setSaving] = useState(false);

  const handleChange = (key, value) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const [saveStatus, setSaveStatus] = useState(null); // { ok: boolean, text: string }

  const handleSave = async () => {
    setSaving(true);
    setSaveStatus(null);
    // Explicitly update individual preferences via onSave
    let failed = 0;
    let unauthorized = false;
    for (const [key, value] of Object.entries(formData)) {
      const result = await onSave(key, value);
      if (!result?.ok) {
        failed++;
        if (result?.status === 401 || result?.status === 403) unauthorized = true;
      }
    }
    // Reload once after the batch (not after every key)
    if (failed < Object.keys(formData).length && onSaved) {
      await onSaved();
    }
    setSaving(false);
    if (failed === 0) {
      setSaveStatus({ ok: true, text: 'Settings saved.' });
    } else if (unauthorized) {
      setSaveStatus({ ok: false, text: 'Admin session expired. Close Settings and log in again.' });
    } else {
      setSaveStatus({ ok: false, text: `${failed} setting(s) could not be saved. Check the server and try again.` });
    }
  };

  const tabs = [
    { id: 'general', label: 'App Identity', icon: '🆔' },
    { id: 'ticket', label: 'Ticket Content', icon: '🎫' },
  ];

  return (
    <div className="ts-settings-overlay" onClick={onClose}>
      <div className="ts-settings-modal ts-settings-modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="ts-settings-header">
          <h2>⚙️ Professional Theme Engine</h2>
          <button className="ts-settings-close" onClick={onClose}>✕</button>
        </div>

        <div className="ts-tabs-nav">
          {tabs.map(tab => (
            <button
              key={tab.id}
              className={`ts-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span className="ts-tab-icon">{tab.icon}</span>
              <span className="ts-tab-label">{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="ts-settings-wrapper">
          <div className="ts-settings-content">

            {activeTab === 'general' && (
              <div className="ts-settings-tab-pane">
                <div className="ts-settings-section">
                  <h3>App Branding Content</h3>
                  <div className="ts-settings-field">
                    <label>App Display Name</label>
                    <input type="text" value={formData.appName} onChange={(e) => handleChange('appName', e.target.value)} />
                  </div>
                  <div className="ts-settings-field">
                    <label>Logo URL (Public Path)</label>
                    <input type="text" value={formData.logo} onChange={(e) => handleChange('logo', e.target.value)} />
                  </div>
                  <div className="ts-compact-row">
                    <div className="ts-settings-field">
                      <label>Company/Institution</label>
                      <input type="text" value={formData.company} onChange={(e) => handleChange('company', e.target.value)} />
                    </div>
                    <div className="ts-settings-field">
                      <label>Location/Site Name</label>
                      <input type="text" value={formData.location} onChange={(e) => handleChange('location', e.target.value)} />
                    </div>
                  </div>
                  <div className="ts-settings-field">
                    <label>Colors, tiles, fonts &amp; saved themes</label>
                    <button
                      type="button"
                      className="ts-settings-save"
                      style={{ alignSelf: 'flex-start' }}
                      onClick={onOpenAppearance}
                      disabled={!onOpenAppearance}
                    >
                      🎨 Open appearance editor
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'ticket' && (
              <div className="ts-settings-tab-pane">
                <div className="ts-settings-section">
                  <h3>Thermal Print Content</h3>
                  <div className="ts-settings-field">
                    <label>Paper Width</label>
                    <div className="ts-radio-group ts-inline-radio">
                      <label className="ts-radio-label"><input type="radio" name="paperWidth" value="58" checked={formData.ticketPaperWidth === '58'} onChange={(e) => handleChange('ticketPaperWidth', e.target.value)} /> 58mm</label>
                      <label className="ts-radio-label"><input type="radio" name="paperWidth" value="88" checked={formData.ticketPaperWidth === '88'} onChange={(e) => handleChange('ticketPaperWidth', e.target.value)} /> 88mm</label>
                    </div>
                  </div>

                  <div className="ts-settings-field">
                    <label>Print Toggles</label>
                    <div className="ts-checkbox-grid">
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketAutoPrint === 'true'} onChange={(e) => handleChange('ticketAutoPrint', e.target.checked ? 'true' : 'false')} /> Auto print immediately</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowCompany === 'true'} onChange={(e) => handleChange('ticketShowCompany', e.target.checked ? 'true' : 'false')} /> Company</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowSite === 'true'} onChange={(e) => handleChange('ticketShowSite', e.target.checked ? 'true' : 'false')} /> Site</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowDateTime === 'true'} onChange={(e) => handleChange('ticketShowDateTime', e.target.checked ? 'true' : 'false')} /> Date/Time</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowTitle === 'true'} onChange={(e) => handleChange('ticketShowTitle', e.target.checked ? 'true' : 'false')} /> Title</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowNumber === 'true'} onChange={(e) => handleChange('ticketShowNumber', e.target.checked ? 'true' : 'false')} /> Number</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowService === 'true'} onChange={(e) => handleChange('ticketShowService', e.target.checked ? 'true' : 'false')} /> Service</label>
                      <label className="ts-checkbox-label"><input type="checkbox" checked={formData.ticketShowThanks === 'true'} onChange={(e) => handleChange('ticketShowThanks', e.target.checked ? 'true' : 'false')} /> Thanks</label>
                    </div>
                  </div>

                  <div className="ts-settings-field">
                    <label>Footer Text</label>
                    <input type="text" value={formData.ticketThanksText} onChange={(e) => handleChange('ticketThanksText', e.target.value)} />
                  </div>
                </div>
              </div>
            )}

          </div>

          <div className="ts-settings-sidebar">
            <TicketPreview formData={formData} />
          </div>
        </div>

        <div className="ts-settings-footer">
          {saveStatus && (
            <span className={`ts-settings-save-status ${saveStatus.ok ? 'ok' : 'fail'}`} role="status">
              {saveStatus.text}
            </span>
          )}
          <button className="ts-settings-save" onClick={handleSave} disabled={saving}>
            {saving ? 'Applying...' : '💾 Save & Apply System'}
          </button>
          <button className="ts-settings-cancel" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export default Settings;
