import React, { useEffect, useState } from 'react';
import api from '../api';
import appBuild from '../appBuild';
import './About.css';

function About({ prefs, onClose }) {
  const [server, setServer] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get('/version').then(res => { if (alive) setServer(res.data); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const company = (prefs && prefs.company) || process.env.REACT_APP_COMPANY_NAME || 'BlitQ Solutions';
  const location = (prefs && prefs.location) || process.env.REACT_APP_LOCATION || 'Your Location';

  return (
    <div className="ts-about-modal-overlay" onClick={onClose}>
      <div className="ts-about-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ts-about-header">
          <h2>About This Application</h2>
          <button className="ts-about-close" onClick={onClose} title="Close">✕</button>
        </div>

        <div className="ts-about-content">
          <div className="ts-about-section">
            <h3>Application</h3>
            <div className="ts-about-info">
              <p><strong>Name:</strong> {appBuild.name} kiosk</p>
              <p><strong>Version:</strong> {appBuild.version}</p>
              <p><strong>Build:</strong> {appBuild.build}{appBuild.commit ? ` (${appBuild.commit})` : ''}</p>
              {server && <p><strong>Server:</strong> {server.version} build {server.build}</p>}
            </div>
          </div>

          <div className="ts-about-section">
            <h3>Organization</h3>
            <div className="ts-about-info">
              <p><strong>Company:</strong> {company}</p>
              <p><strong>Location:</strong> {location}</p>
            </div>
          </div>

          <div className="ts-about-section">
            <h3>About</h3>
            <p className="ts-about-description">
              This is the BlitQS queue management kiosk, a touchscreen interface designed for efficient service delivery and customer management.
            </p>
          </div>
        </div>

        <div className="ts-about-footer">
          <button className="ts-about-btn-close" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export default About;
