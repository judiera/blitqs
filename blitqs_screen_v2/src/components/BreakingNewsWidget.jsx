import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../utils/api';
import './BreakingNewsWidget.css';

/**
 * BreakingNewsWidget
 * Displays a ticker with [title] and [content] items looping.
 * Fetches data on startup, then listens for updates via SSE.
 */
function BreakingNewsWidget({
  refreshInterval = 15000,
  fixed = false,
  width,
  height,
  background = 'rgba(0,0,0,0.8)',
  titleBg = '#e50914',
  titleColor = '#fff',
  contentColor = '#fff',
  titleFontSize = 24,
  contentFontSize = 20,
  mode = 'fade',        // 'fade': one message at a time · 'scroll': scrolling ticker
  speed = 120,          // scroll speed in px per second
  badgeText = '',       // fixed badge text (empty = each item's title)
  style,
}) {
  const [items, setItems] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const timerRef = useRef(null);
  const sseRef = useRef(null);

  // Load breaking news data from API - memoized to prevent recreation on every render
  const load = useCallback(async () => {
    try {
      console.log('[BreakingNewsWidget] Fetching breaking news...');
      const res = await api.get('/display/breakingnews');
      const data = Array.isArray(res.data) ? res.data : [];
      console.log('[BreakingNewsWidget] Loaded items:', data.length);
      setItems(data);
    } catch (err) {
      console.error('[BreakingNewsWidget] load error', err);
    }
  }, []);

  // Setup SSE listener for updates with auto-reconnection
  useEffect(() => {
    // Load data on startup
    load();

    // SSE connection with auto-reconnect
    const apiUrl = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:3000`;
    let eventSource = null;
    let reconnectTimeout = null;
    let reconnectAttempts = 0;
    const maxReconnectDelay = 30000;

    const connect = () => {
      console.log('[BreakingNewsWidget] Connecting to SSE...');
      eventSource = new EventSource(`${apiUrl}/breakingNews/stream/updates`);
      sseRef.current = eventSource;

      eventSource.onopen = () => {
        console.log('[BreakingNewsWidget] SSE connected');
        reconnectAttempts = 0;
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'breaking-news-update') {
            console.log('[BreakingNewsWidget] Received update signal, reloading data', data);
            load();
          }
        } catch (err) {
          // Ignore keepalive comments
        }
      };

      eventSource.onerror = (err) => {
        console.error('[BreakingNewsWidget] SSE error, will reconnect...', err);
        eventSource.close();
        
        // Exponential backoff
        reconnectAttempts++;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts - 1), maxReconnectDelay);
        console.log(`[BreakingNewsWidget] Reconnecting in ${delay / 1000}s...`);
        
        reconnectTimeout = setTimeout(connect, delay);
      };
    };

    connect();

    // Cleanup on unmount
    return () => {
      if (eventSource) {
        eventSource.close();
      }
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
    };
  }, [load]);

  // Item rotation logic (fade mode; scroll mode advances when the text has crossed)
  useEffect(() => {
    if (!items.length || mode === 'scroll') return;
    const duration = Math.max(3, Number(items[currentIndex]?.displayDurationSec || 8));
    timerRef.current = setTimeout(() => {
      setCurrentIndex(i => (i + 1) % items.length);
    }, duration * 1000);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [items, currentIndex, mode]);

  if (!items.length) return null;
  const item = items[currentIndex % items.length];
  const badge = badgeText || item.title;

  if (mode === 'scroll') {
    // Duration so the text crosses the whole bar at `speed` px/s
    const textWidth = String(item.content || '').length * contentFontSize * 0.55;
    const duration = Math.max(4, ((width || 1000) + textWidth) / Math.max(20, speed));
    return (
      <div className={`breaking-news-bar breaking-news-scroll ${fixed ? 'fixed' : ''}`}
        style={{ background, color: contentColor, width: width ?? '100%', height: height ?? undefined, ...(style || {}) }}>
        {badge && (
          <div className="breaking-news-title" style={{ background: titleBg, color: titleColor, fontSize: `${titleFontSize}px` }}>
            {badge}
          </div>
        )}
        <div className="breaking-news-track">
          <span
            key={`scroll-${currentIndex}-${item.id ?? ''}`}
            className="breaking-news-scroller"
            style={{ color: contentColor, fontSize: `${contentFontSize}px`, animationDuration: `${duration}s` }}
            onAnimationEnd={() => setCurrentIndex(i => i + 1) /* item is picked modulo, key must change */}
          >
            {item.content}
          </span>
        </div>
      </div>
    );
  }

  const containerStyle = {
    background,
    color: contentColor,
    width: width ?? '100%',
    height: height ?? undefined,
    ...(style || {}),
  };

  return (
    <div className={`breaking-news-bar ${fixed ? 'fixed' : ''}`} style={containerStyle}>
      <div key={`item-${currentIndex}-${titleFontSize}-${contentFontSize}`} className="breaking-news-content-wrapper">
        <div className="breaking-news-title" style={{ background: titleBg, color: titleColor, fontSize: `${titleFontSize}px` }}>
          {item.title}
        </div>
        <div className="breaking-news-content" style={{ color: contentColor, fontSize: `${contentFontSize}px` }}>
          {item.content}
        </div>
      </div>
    </div>
  );
}

export default BreakingNewsWidget;
