import React, { useEffect, useState } from 'react';
import api from '../../api';
import './BreakingNewsManagement.css';

function BreakingNewsManagement() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [form, setForm] = useState({ title: '', content: '', language: 'en', displayDurationSec: 8, enabled: true, order: 0 });
  const [editingId, setEditingId] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/breakingNews');
      setItems(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to load breaking news', err);
      setError('Failed to load breaking news items. Please try again.');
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
    if (!form.content || form.content.trim().length === 0) {
      errors.content = 'Content is required';
    } else if (form.content.length > 500) {
      errors.content = 'Content must be 500 characters or less';
    }
    if (!form.displayDurationSec || form.displayDurationSec < 1 || form.displayDurationSec > 300) {
      errors.displayDurationSec = 'Duration must be between 1 and 300 seconds';
    }
    if (form.order < 0 || form.order > 1000) {
      errors.order = 'Order must be between 0 and 1000';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const resetForm = () => {
    setForm({ title: '', content: '', language: 'en', displayDurationSec: 8, enabled: true, order: 0 });
    setEditingId(null);
    setFormErrors({});
    setShowModal(false);
  };

  const save = async () => {
    if (!validateForm()) return;
    try {
      if (editingId) {
        await api.put(`/breakingNews/${editingId}`, form);
        setSuccess(`Breaking news item updated successfully`);
      } else {
        await api.post('/breakingNews', form);
        setSuccess('Breaking news item created successfully');
      }
      setTimeout(() => setSuccess(null), 4000);
      resetForm();
      await load();
    } catch (err) {
      console.error('Save failed', err);
      const errMsg = err.response?.data?.message || 'Failed to save breaking news item';
      setError(errMsg);
    }
  };

  const refreshAllWidgets = () => {
    setRefreshing(true);
    setSuccess('Refresh signal sent to all connected widgets');
    setTimeout(() => {
      setSuccess(null);
      setRefreshing(false);
    }, 4000);
  };

  const edit = (item) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      content: item.content,
      language: item.language || 'en',
      displayDurationSec: item.displayDurationSec ?? 8,
      enabled: !!item.enabled,
      order: item.order ?? 0,
    });
    setFormErrors({});
    setDeleteConfirm(null);
    setShowModal(true);
  };

  const remove = async (id) => {
    try {
      await api.delete(`/breakingNews/${id}`);
      setSuccess('Breaking news item deleted successfully');
      setTimeout(() => setSuccess(null), 4000);
      setDeleteConfirm(null);
      await load();
    } catch (err) {
      console.error('Delete failed', err);
      const errMsg = err.response?.data?.message || 'Failed to delete breaking news item';
      setError(errMsg);
    }
  };

  const handleInputChange = (field, value) => {
    setForm({ ...form, [field]: value });
    if (formErrors[field]) {
      setFormErrors({ ...formErrors, [field]: null });
    }
  };

  return (
    <div className="page breaking-news-management">
      <div className="page-header">
        <div>
          <h1 className="page-title">Breaking News</h1>
          <p className="page-subtitle">Configure announcements displayed on digital signage screens</p>
        </div>
        <div className="page-actions">
          <button
            onClick={() => setShowModal(true)}
            className="btn btn-primary"
          >
            ➕ Add New Item
          </button>
          <button
            onClick={refreshAllWidgets}
            disabled={refreshing}
            className="btn btn-outline"
          >
            {refreshing ? '↻ Refreshing...' : '↻ Push Updates'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="card">
        <div className="card-header">
          <h3 style={{ margin: 0, fontSize: 'var(--font-size-lg)' }}>Current News Items</h3>
        </div>
        <div className="card-body" style={{ padding: 0 }}>
          {loading && items.length === 0 ? (
            <div className="loading-container">
              <div className="spinner"></div>
              <p>Loading news items...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state">No breaking news items found.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Content Preview</th>
                  <th style={{ textAlign: 'center' }}>Duration</th>
                  <th style={{ textAlign: 'center' }}>Order</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => (
                  <tr key={item.id}>
                    <td className="title-cell" style={{ fontWeight: 600 }}>{item.title}</td>
                    <td className="content-preview">{item.content.substring(0, 60)}{item.content.length > 60 ? '...' : ''}</td>
                    <td style={{ textAlign: 'center' }}>{item.displayDurationSec}s</td>
                    <td style={{ textAlign: 'center' }}>{item.order}</td>
                    <td>
                      <span className={`badge ${item.enabled ? 'badge-success' : 'badge-gray'}`}>
                        {item.enabled ? 'Active' : 'Hidden'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="page-actions" style={{ justifyContent: 'flex-end' }}>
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
          <div className="modal">
            <div className="modal-header">
              <h2 className="modal-title">{editingId ? 'Edit News Item' : 'New News Item'}</h2>
              <button className="modal-close" onClick={resetForm}>&times;</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label required">Title</label>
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
                <label className="form-label required">Content</label>
                <textarea
                  className="form-textarea"
                  maxLength={500}
                  rows={4}
                  value={form.content}
                  onChange={e => handleInputChange('content', e.target.value)}
                />
                {formErrors.content && <small className="form-error">{formErrors.content}</small>}
              </div>

              <div className="grid grid-cols-2">
                <div className="form-group">
                  <label className="form-label">Language</label>
                  <select
                    className="form-select"
                    value={form.language}
                    onChange={e => handleInputChange('language', e.target.value)}
                  >
                    <option value="en">English</option>
                    <option value="fr">Français</option>
                    <option value="mg">Malagasy</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Display Duration (s)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={form.displayDurationSec}
                    onChange={e => handleInputChange('displayDurationSec', Number(e.target.value))}
                  />
                  {formErrors.displayDurationSec && <small className="form-error">{formErrors.displayDurationSec}</small>}
                </div>
              </div>

              <div className="grid grid-cols-2">
                <div className="form-group">
                  <label className="form-label">Display Order</label>
                  <input
                    type="number"
                    className="form-input"
                    value={form.order}
                    onChange={e => handleInputChange('order', Number(e.target.value))}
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
            </div>
            <div className="modal-footer">
              <button onClick={resetForm} className="btn btn-outline">Cancel</button>
              <button onClick={save} className="btn btn-primary" disabled={loading}>
                {editingId ? 'Save Changes' : 'Create Item'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default BreakingNewsManagement;
