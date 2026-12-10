import { useState, useEffect } from 'react';
import api from './api';

// Cache for display theme
let themeCache = null;
let lastFetchTime = 0;
const CACHE_DURATION = 60000; // 1 minute

/**
 * Fetch display theme preferences from the API
 * Respects cache and returns defaults on error
 */
const fetchDisplayTheme = async () => {
  const now = Date.now();
  
  // Return cached data if still fresh
  if (themeCache && (now - lastFetchTime) < CACHE_DURATION) {
    return themeCache;
  }

  try {
    const response = await api.get('/display/sitepreferences');
    const prefs = response.data || {};
    
    // Map API response to theme object with defaults
    themeCache = {
      // Header colors
      colorHead1: prefs._colorHead1 || '#1976d2',
      colorHead2: prefs._colorHead2 || '#1565c0',
      
      // Title colors
      colorTitle1: prefs._colorTitle1 || '#1976d2',
      colorTitle2: prefs._colorTitle2 || '#1565c0',
      
      // Text colors
      colorDate: prefs._colorDate || '#424242',
      colorHour: prefs._colorHour || '#212121',
      neutralTextColor: prefs.display_neutral_text_color || '#424242',
      
      // Background colors
      colorBackground: prefs._colorBackground || '#f5f5f5',
      
      // Layout
      mediaMaxHeightVh: prefs.display_media_max_height_vh || '70',
      
      // Transitions & effects
      transitionEffect: prefs.display_transition_effect || 'fade',
      
      // QR code visibility
      showQrCode: prefs.display_show_qr_code === 'true' || false,
      
      // Grid & spacing defaults
      gridGap: '8px',
      padding: '12px',
    };
    
    lastFetchTime = now;
    return themeCache;
  } catch (error) {
    console.error('[useTheme] Error fetching display theme:', error);
    // Return safe defaults on error
    return {
      colorHead1: '#1976d2',
      colorHead2: '#1565c0',
      colorTitle1: '#1976d2',
      colorTitle2: '#1565c0',
      colorDate: '#424242',
      colorHour: '#212121',
      neutralTextColor: '#424242',
      colorBackground: '#f5f5f5',
      mediaMaxHeightVh: '70',
      transitionEffect: 'fade',
      showQrCode: false,
      gridGap: '8px',
      padding: '12px',
    };
  }
};

/**
 * React hook to access display theme
 * Returns theme object with loading & error states
 */
export const useTheme = () => {
  const [theme, setTheme] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const loadTheme = async () => {
      try {
        setLoading(true);
        setError(null);
        const fetchedTheme = await fetchDisplayTheme();
        setTheme(fetchedTheme);
      } catch (err) {
        setError(err);
        console.error('[useTheme] Failed to load theme:', err);
      } finally {
        setLoading(false);
      }
    };

    loadTheme();
  }, []);

  return { theme, loading, error };
};

/**
 * Clear the theme cache (useful for manual refresh)
 */
export const clearThemeCache = () => {
  themeCache = null;
  lastFetchTime = 0;
};

/**
 * Get theme synchronously (cached value, no new fetch)
 */
export const getCachedTheme = async () => {
  return await fetchDisplayTheme();
};
