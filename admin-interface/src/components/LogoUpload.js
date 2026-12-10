import React, { useRef, useState } from 'react';
import api from '../api';
import { useToast } from './ToastNotification';

export const LOGO_ACCEPT = '.png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml';
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * "Upload…" button for a company logo (PNG, JPEG or SVG, 2 MB max). The backend checks the
 * file (POST /branding/logo) and returns its path (/branding/<file>), passed to onUploaded.
 * The caller stores that path in the preference; nothing is saved here.
 */
const LogoUpload = ({ onUploaded, disabled, label = 'Upload…' }) => {
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (!file) return;
    if (!/\.(png|jpe?g|svg)$/i.test(file.name)) {
      toast.error('Choose a PNG, JPEG or SVG image');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error('The logo is too large (2 MB max)');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api.post('/branding/logo', form);
      onUploaded(res.data.url);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not upload the logo');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn-secondary" disabled={disabled || busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : label}
      </button>
      <input ref={input} type="file" accept={LOGO_ACCEPT} hidden onChange={onFile} />
    </>
  );
};

export default LogoUpload;
