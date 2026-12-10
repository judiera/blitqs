import React, { useEffect, useRef, useState } from 'react';
import api from '../../api';
import './MediaManager.css';

const API_BASE = process.env.REACT_APP_API_URL || `http://${window.location.hostname}:3000`;

const MediaManager = () => {
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState('');
  const fileInputRef = useRef(null);
  const [preview, setPreview] = useState(null); // current media in dialog
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' or 'list'

  const fullUrl = (url) => {
    if (!url) return '';
    if (url.startsWith('http')) return url;
    return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
  };

  const fetchMedia = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/media-api/list');
      setMedia(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Failed to load media');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (filename) => {
    if (!window.confirm(`Delete ${filename}? This cannot be undone.`)) return;
    setDeleting(prev => ({ ...prev, [filename]: true }));
    setError('');
    setSuccess('');
    try {
      await api.delete(`/media-api/${encodeURIComponent(filename)}`);
      setSuccess('Deleted successfully');
      fetchMedia();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Delete failed');
    } finally {
      setDeleting(prev => ({ ...prev, [filename]: false }));
    }
  };

  const handleSelect = async (item) => {
    setSelected(item.filename);
    setSuccess(`Selected: ${item.filename}`);
    setError('');
    // Attempt to copy URL for convenience
    const url = fullUrl(item.url);
    if (navigator?.clipboard && url) {
      try {
        await navigator.clipboard.writeText(url);
        setSuccess(`Selected & copied URL: ${url}`);
      } catch (e) {
        // Ignore clipboard errors
      }
    }
  };

  useEffect(() => {
    fetchMedia();
  }, []);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    setSuccess('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      await api.post('/media-api/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setSuccess('Upload complete');
      fetchMedia();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const triggerFileDialog = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  return (
    <div className="page media-manager">
      <div className="page-header">
        <div>
          <h1 className="page-title">Media Assets</h1>
          <p className="page-subtitle">Manage static images and videos for display screens</p>
        </div>
        <div className="page-actions">
          <div className="view-toggle" style={{ display: 'flex', background: 'var(--bg-tertiary)', padding: '4px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
            <button
              className={`btn btn-sm ${viewMode === 'grid' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setViewMode('grid')}
              title="Grid View"
            >
              ⬜
            </button>
            <button
              className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setViewMode('list')}
              title="List View"
            >
              ≡
            </button>
          </div>
          <div className="search-wrapper" style={{ position: 'relative' }}>
            <input
              type="text"
              placeholder="Search assets..."
              className="form-input"
              style={{ width: '250px', paddingRight: '35px' }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
          </div>
          <button className="btn btn-outline" onClick={fetchMedia} disabled={loading}>
            ↻ Refresh List
          </button>
          <button className="btn btn-primary" onClick={triggerFileDialog} disabled={uploading}>
            {uploading ? 'Uploading…' : '➕ Upload New Asset'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*"
            onChange={handleUpload}
            disabled={uploading}
            className="file-input-hidden"
            style={{ display: 'none' }}
          />
        </div>
      </div>

      {(error || success) && (
        <div className="status-messages" style={{ marginBottom: 'var(--spacing-lg)' }}>
          {error && <div className="alert alert-danger">{error}</div>}
          {success && <div className="alert alert-success">{success}</div>}
        </div>
      )}

      <div
        className={`upload-dropzone ${uploading ? 'uploading' : ''}`}
        onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }}
        onDragLeave={(e) => { e.preventDefault(); e.currentTarget.classList.remove('drag-over'); }}
        onDrop={(e) => {
          e.preventDefault();
          e.currentTarget.classList.remove('drag-over');
          const file = e.dataTransfer.files[0];
          if (file) handleUpload({ target: { files: [file] } });
        }}
        onClick={triggerFileDialog}
      >
        <div className="dropzone-content">
          <span className="dropzone-icon">{uploading ? '⌛' : '📁'}</span>
          <div className="dropzone-text">
            <strong>{uploading ? 'Uploading your asset...' : 'Click or Drag & Drop to Upload'}</strong>
            <p>Support for Images (JPG, PNG, WebP) and Videos (MP4)</p>
          </div>
        </div>
      </div>

      {viewMode === 'grid' ? (
        <div className="media-grid">
          {media
            .filter(item => item.filename.toLowerCase().includes(searchQuery.toLowerCase()))
            .length === 0 && !loading && (
              <div className="empty-state card" style={{ gridColumn: '1 / -1', padding: 'var(--spacing-2xl)' }}>
                <span style={{ fontSize: '3rem' }}>🔍</span>
                <h3>No matching assets</h3>
                <p>We couldn't find any assets matching your search criteria.</p>
              </div>
            )}
          {media
            .filter(item => item.filename.toLowerCase().includes(searchQuery.toLowerCase()))
            .map((item) => {
              const url = fullUrl(item.url);
              const isDeleting = !!deleting[item.filename];

              return (
                <div
                  className={`media-card card ${isDeleting ? 'deleting' : ''}`}
                  key={item.filename}
                >
                  <div className="media-preview" onClick={() => setPreview({ ...item, url })}>
                    {item.type === 'video' ? (
                      <div className="video-thumb-container">
                        <video src={url} muted preload="metadata" />
                        <div className="play-overlay">▶</div>
                      </div>
                    ) : (
                      <img src={url} alt={item.filename} loading="lazy" />
                    )}
                    <div className="media-type-badge">{item.type}</div>
                  </div>

                  <div className="media-info">
                    <div className="media-name" title={item.filename}>{item.filename}</div>
                    <div className="media-actions-row">
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => handleSelect(item)}
                        title="Copy URL to clipboard"
                      >
                        🔗 Copy Link
                      </button>
                      <button
                        className="btn btn-sm btn-ghost"
                        style={{ color: 'var(--danger-500)' }}
                        onClick={() => handleDelete(item.filename)}
                        disabled={isDeleting}
                      >
                        {isDeleting ? '...' : '🗑️ Delete'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: '60px' }}>Preview</th>
                <th>Filename</th>
                <th>Type</th>
                <th>URL Path</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {media
                .filter(item => item.filename.toLowerCase().includes(searchQuery.toLowerCase()))
                .map((item) => {
                  const url = fullUrl(item.url);
                  const isDeleting = !!deleting[item.filename];
                  return (
                    <tr key={item.filename}>
                      <td>
                        <div
                          className="list-preview-mini"
                          onClick={() => setPreview({ ...item, url })}
                          style={{ width: '40px', height: '40px', borderRadius: '4px', overflow: 'hidden', cursor: 'pointer', background: 'var(--bg-tertiary)' }}
                        >
                          {item.type === 'video' ? '🎬' : <img src={url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                        </div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{item.filename}</td>
                      <td>
                        <span className="badge badge-gray">{item.type}</span>
                      </td>
                      <td style={{ fontSize: '11px', color: 'var(--text-tertiary)', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <code>{url}</code>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                          <button className="btn btn-sm btn-outline" onClick={() => handleSelect(item)}>Link</button>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ color: 'var(--danger-500)' }}
                            onClick={() => handleDelete(item.filename)}
                            disabled={isDeleting}
                          >
                            {isDeleting ? '...' : 'Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              {media.filter(item => item.filename.toLowerCase().includes(searchQuery.toLowerCase())).length === 0 && (
                <tr>
                  <td colSpan="5" className="empty-state" style={{ padding: 'var(--spacing-xl)' }}>No matching assets found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {preview && (
        <div className="media-dialog" onClick={() => setPreview(null)}>
          <div className="media-dialog__content" onClick={(e) => e.stopPropagation()}>
            <div className="media-dialog__header">
              <div>
                <div className="media-name" title={preview.filename}>{preview.filename}</div>
                <div className="media-type">{preview.type}</div>
              </div>
              <button className="close-btn" onClick={() => setPreview(null)}>✕</button>
            </div>
            <div className="media-dialog__body">
              {preview.type === 'video' ? (
                <video src={preview.url} controls autoPlay style={{ width: '100%', maxHeight: '70vh' }} />
              ) : (
                <img src={preview.url} alt={preview.filename} style={{ width: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MediaManager;
