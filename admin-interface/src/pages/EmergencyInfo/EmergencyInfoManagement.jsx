import React, { useEffect, useState } from 'react';
import api from '../../api';
import './EmergencyInfoManagement.css';

function EmergencyInfoManagement() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [form, setForm] = useState({
    title: '',
    messageEn: '',
    messageFr: '',
    messageMg: '',
    color: '255,0,0,1',
    enabled: true,
    priority: 0,
    blinkingIntervalMs: 500,
  });
  const [editingId, setEditingId] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [triggering, setTriggering] = useState(null);
  const [showModal, setShowModal] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/emergencyInfo');
      setItems(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to load emergency info', err);
      setError('Failed to load emergency items. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const validateForm = () => {
    const errors = {};
    if (!form.title || form.title.trim().length === 0) {
      errors.title = 'Title is required';
    } else if (form.title.length > 100) {
      errors.title = 'Title must be 100 characters or less';
    }
    // At least one language message is required
    const hasMessage = form.messageEn || form.messageFr || form.messageMg;
    if (!hasMessage) {
      errors.message = 'At least one message language is required';
    }
    if (form.priority < 0 || form.priority > 100) {
      errors.priority = 'Priority must be between 0 and 100';
    }
    if (form.blinkingIntervalMs < 100 || form.blinkingIntervalMs > 2000) {
      errors.blinkingIntervalMs = 'Blinking interval must be between 100 and 2000 ms';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const resetForm = () => {
    setForm({
      title: '',
      messageEn: '',
      messageFr: '',
      messageMg: '',
      color: '255,0,0,1',
      enabled: true,
      priority: 0,
      blinkingIntervalMs: 500,
    });
    setEditingId(null);
    setFormErrors({});
    setShowModal(false);
  };

  const save = async () => {
    if (!validateForm()) return;
    try {
      if (editingId) {
        await api.put(`/emergencyInfo/${editingId}`, form);
        setSuccess(`Emergency alert updated successfully`);
      } else {
        await api.post('/emergencyInfo', form);
        setSuccess('Emergency alert created successfully');
      }
      setTimeout(() => setSuccess(null), 4000);
      resetForm();
      await load();
    } catch (err) {
      console.error('Save failed', err);
      const errMsg = err.response?.data?.message || 'Failed to save emergency alert';
      setError(errMsg);
    }
  };

  const edit = (item) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      messageEn: item.messageEn || '',
      messageFr: item.messageFr || '',
      messageMg: item.messageMg || '',
      color: item.color || '255,0,0,1',
      enabled: !!item.enabled,
      priority: item.priority ?? 0,
      blinkingIntervalMs: item.blinkingIntervalMs ?? 500,
    });
    setFormErrors({});
    setDeleteConfirm(null);
    setShowModal(true);
  };

  const remove = async (id) => {
    try {
      await api.delete(`/emergencyInfo/${id}`);
      setSuccess('Emergency alert deleted successfully');
      setTimeout(() => setSuccess(null), 4000);
      setDeleteConfirm(null);
      await load();
    } catch (err) {
      console.error('Delete failed', err);
      const errMsg = err.response?.data?.message || 'Failed to delete emergency alert';
      setError(errMsg);
    }
  };

  const triggerAlert = async (id) => {
    setTriggering(id);
    try {
      const res = await api.post(`/emergencyInfo/${id}/trigger`);
      setSuccess(`Alert triggered! Sent to ${res.data.clientCount} connected screen(s)`);
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      console.error('Trigger failed', err);
      const errMsg = err.response?.data?.message || 'Failed to trigger alert';
      setError(errMsg);
      setTimeout(() => setError(null), 4000);
    } finally {
      setTriggering(null);
    }
  };

  const dismissAllAlerts = async () => {
    try {
      const res = await api.post('/emergencyInfo/dismiss');
      setSuccess(`Alert dismissed on ${res.data.clientCount} connected screen(s)`);
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      console.error('Dismiss failed', err);
      const errMsg = err.response?.data?.message || 'Failed to dismiss alerts';
      setError(errMsg);
      setTimeout(() => setError(null), 4000);
    }
  };

  const handleInputChange = (field, value) => {
    setForm({ ...form, [field]: value });
    if (formErrors[field]) {
      setFormErrors({ ...formErrors, [field]: null });
    }
  };

  // Parse color for preview
  const colorParts = (form.color || '255,0,0,1').split(',');
  const r = colorParts[0] || 255;
  const g = colorParts[1] || 0;
  const b = colorParts[2] || 0;
  const a = colorParts[3] || 1;
  const previewColor = `rgba(${r},${g},${b},${a})`;

  return (
    <div className="page emergency-info-management">
      <div className="page-header">
        <div>
          <h1 className="page-title">Emergency Management</h1>
          <p className="page-subtitle">Configure and trigger urgent alerts for all screens</p>
        </div>
        <div className="page-actions">
          <button
            onClick={() => setShowModal(true)}
            className="btn btn-primary"
          >
            ➕ Create New Alert
          </button>
          <button
            onClick={dismissAllAlerts}
            className="btn btn-outline"
            style={{ color: 'var(--danger-500)', borderColor: 'rgba(244, 63, 94, 0.3)' }}
          >
            ✕ Dismiss All Alerts
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card">
        <div className="card-header">
          <h3 style={{ margin: 0, fontSize: 'var(--font-size-lg)' }}>Current Emergency Alerts</h3>
        </div>
        <div className="card-body" style={{ padding: 0 }}>
          {loading && items.length === 0 ? (
            <div className="loading-container">
              <div className="spinner"></div>
              <p>Loading alerts...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state">No emergency alerts configured.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Alert Title</th>
                  <th>Languages</th>
                  <th style={{ textAlign: 'center' }}>Priority</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => (
                  <tr key={item.id}>
                    <td className="title-cell" style={{ fontWeight: 600 }}>{item.title}</td>
                    <td className="languages-cell">
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {item.messageEn && <span className="badge" style={{ background: 'rgba(56, 189, 248, 0.1)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.2)' }}>EN</span>}
                        {item.messageFr && <span className="badge" style={{ background: 'rgba(167, 139, 250, 0.1)', color: '#a78bfa', border: '1px solid rgba(167, 139, 250, 0.2)' }}>FR</span>}
                        {item.messageMg && <span className="badge" style={{ background: 'rgba(251, 191, 36, 0.1)', color: '#fbbf24', border: '1px solid rgba(251, 191, 36, 0.2)' }}>MG</span>}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className="node-code">{item.priority}</span>
                    </td>
                    <td>
                      <span className={`badge ${item.enabled ? 'badge-success' : 'badge-gray'}`}>
                        {item.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="page-actions" style={{ justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => triggerAlert(item.id)}
                          className="btn btn-sm"
                          style={{
                            background: triggering === item.id ? 'var(--warning-900)' : 'rgba(245, 158, 11, 0.1)',
                            color: 'var(--warning-500)',
                            border: '1px solid rgba(245, 158, 11, 0.3)',
                            boxShadow: triggering === item.id ? 'none' : '0 0 10px rgba(245, 158, 11, 0.1)'
                          }}
                          disabled={triggering === item.id}
                        >
                          {triggering === item.id ? 'Sending...' : '📡 Broadcast'}
                        </button>
                        <button onClick={() => edit(item)} className="btn btn-sm btn-outline">Edit</button>
                        <button onClick={() => remove(item.id)} className="btn btn-sm btn-ghost" style={{ color: 'var(--danger-500)' }}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {showModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '800px' }}>
            <div className="modal-header">
              <h2 className="modal-title">{editingId ? 'Edit Emergency Alert' : 'New Emergency Alert'}</h2>
              <button className="modal-close" onClick={resetForm}>&times;</button>
            </div>
            <div className="modal-body">
              <div className="grid grid-cols-2">
                <div className="form-group">
                  <label className="form-label required">Alert Title</label>
                  <input
                    type="text"
                    className="form-input"
                    maxLength={100}
                    value={form.title}
                    onChange={e => handleInputChange('title', e.target.value)}
                  />
                  {formErrors.title && <small className="form-error">{formErrors.title}</small>}
                </div>

                <div className="form-group">
                  <label className="form-label">Alert Accent Color</label>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                    <input
                      type="color"
                      style={{ border: 'none', background: 'transparent', width: '40px', height: '40px', cursor: 'pointer', padding: 0 }}
                      value={`#${parseInt(r).toString(16).padStart(2, '0')}${parseInt(g).toString(16).padStart(2, '0')}${parseInt(b).toString(16).padStart(2, '0')}`}
                      onChange={e => {
                        const hex = e.target.value.substring(1);
                        const r = parseInt(hex.substring(0, 2), 16);
                        const g = parseInt(hex.substring(2, 4), 16);
                        const b = parseInt(hex.substring(4, 6), 16);
                        handleInputChange('color', `${r},${g},${b},${a}`);
                      }}
                    />
                    <div
                      className="color-preview-glow"
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '50%',
                        background: previewColor,
                        boxShadow: `0 0 15px ${previewColor}`
                      }}
                    />
                    <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{previewColor}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3">
                <div className="form-group">
                  <label className="form-label">Priority (0-100)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={form.priority}
                    onChange={e => handleInputChange('priority', Number(e.target.value))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Blink Interval (ms)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={form.blinkingIntervalMs}
                    onChange={e => handleInputChange('blinkingIntervalMs', Number(e.target.value))}
                  />
                </div>
                <div className="form-group" style={{ display: 'flex', alignItems: 'center', paddingTop: '24px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={form.enabled}
                      onChange={e => handleInputChange('enabled', e.target.checked)}
                    />
                    <span className="form-label" style={{ marginBottom: 0 }}>Enabled</span>
                  </label>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label required">Emergency Messages</label>
                <div className="grid grid-cols-1" style={{ gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--primary-400)', fontWeight: 600 }}>English</label>
                    <textarea
                      className="form-textarea"
                      placeholder="Message in English..."
                      rows={2}
                      value={form.messageEn}
                      onChange={e => handleInputChange('messageEn', e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--primary-400)', fontWeight: 600 }}>French</label>
                    <textarea
                      className="form-textarea"
                      placeholder="Message in French..."
                      rows={2}
                      value={form.messageFr}
                      onChange={e => handleInputChange('messageFr', e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--primary-400)', fontWeight: 600 }}>Malagasy</label>
                    <textarea
                      className="form-textarea"
                      placeholder="Message in Malagasy..."
                      rows={2}
                      value={form.messageMg}
                      onChange={e => handleInputChange('messageMg', e.target.value)}
                    />
                  </div>
                </div>
                {formErrors.message && <small className="form-error">{formErrors.message}</small>}
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={resetForm} className="btn btn-outline">Cancel</button>
              <button onClick={save} className="btn btn-primary" disabled={loading}>
                {editingId ? 'Save Changes' : 'Create Alert'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default EmergencyInfoManagement;
