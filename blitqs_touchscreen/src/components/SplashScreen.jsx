import React, { useEffect, useState } from 'react';
import '../styles/SplashScreen.css';

const SPLASH_MS = 1500;
const FADE_MS = 400;

// Short branded intro shown when the kiosk page loads.
function SplashScreen({ onFinish, prefs }) {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFading(true), SPLASH_MS);
    const doneTimer = setTimeout(onFinish, SPLASH_MS + FADE_MS);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [onFinish]);

  const company = prefs?.company || 'BLIT QS';
  const logo = prefs?.logo;

  return (
    <div className={`splash-screen ${fading ? 'splash-fade-out' : ''}`}>
      <div className="splash-container">
        {logo && (
          <img
            src={logo}
            alt=""
            className="splash-logo"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        )}
        <h1 className="splash-title">{company}</h1>
        {prefs?.location && <p className="splash-subtitle">{prefs.location}</p>}
        <div className="splash-progress" aria-hidden="true">
          <div className="splash-progress-bar" style={{ animationDuration: `${SPLASH_MS}ms` }} />
        </div>
      </div>
    </div>
  );
}

export default SplashScreen;
