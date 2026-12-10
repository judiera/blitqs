import api from './api';
import { dayName, formatDate, formatTime, monthName } from './locale';
import appBuild from '../appBuild';

// Name, version and build number of this program (src/buildInfo.json)
const BUILD_VARIABLES = {
  app_name: appBuild.name,
  app_version: appBuild.version,
  app_build: String(appBuild.build),
};

// Cache for system variables
let variablesCache = null;
let lastFetchTime = 0;
const CACHE_DURATION = 60000; // 1 minute

/**
 * Fetch system variables from the API
 */
export const fetchSystemVariables = async () => {
  const now = Date.now();
  
  // Return cached data if still fresh
  if (variablesCache && (now - lastFetchTime) < CACHE_DURATION) {
    return variablesCache;
  }

  try {
    // Fetch site preferences (public route)
    const response = await api.get('/sitepreferences');
    const prefs = response.data || {};
    
    variablesCache = {
      // Map to actual backend keys with robust fallbacks
      company_name: prefs.company || prefs.company_name || prefs.companyName || 'BLIT QS V2.0',
      company_location: prefs.location || prefs.company_location || prefs.companyLocation || 'Main Office',
      ...BUILD_VARIABLES,
    };
    
    lastFetchTime = now;
    return variablesCache;
  } catch (error) {
    console.error('[SystemVariables] Error fetching preferences:', error);
    // Return defaults on error
    return {
      company_name: 'BLIT QS V2.0',
      company_location: 'Main Office',
      ...BUILD_VARIABLES,
    };
  }
};

/**
 * Get current date/time values
 */
const getDateTimeValues = (lang = 'fr') => {
  const now = new Date();
  const time = formatTime(now, { seconds: true });

  return {
    datetime: `${formatDate(now, lang, 'short')} ${time}`,
    date: formatDate(now, lang, 'short'),
    date_long: formatDate(now, lang, 'long'),
    time,
    time_short: formatTime(now),
    day: dayName(now, lang),
    month: monthName(now, lang),
    year: now.getFullYear().toString(),
  };
};

/**
 * Replace variables in text with actual values
 * Supports: [company_name], [company_location], [app_name], [app_version], [app_build],
 *           [datetime], [date], [date_long], [time], [time_short], [day], [month], [year]
 * Day and month names follow `lang` ('fr' | 'mg' | 'en').
 */
export const replaceVariables = async (text, { lang = 'fr' } = {}) => {
  if (!text || typeof text !== 'string') return text;

  // Get system variables from API
  const sysVars = await fetchSystemVariables();

  // Get date/time values (always fresh)
  const dateTimeVars = getDateTimeValues(lang);
  
  // Combine all variables
  const allVars = { ...sysVars, ...dateTimeVars };
  
  // Replace all [variable] patterns
  let result = text;
  Object.keys(allVars).forEach(key => {
    const regex = new RegExp(`\\[${key}\\]`, 'gi');
    result = result.replace(regex, allVars[key]);
  });
  
  return result;
};

/**
 * Clear the cache (useful for manual refresh)
 */
export const clearCache = () => {
  variablesCache = null;
  lastFetchTime = 0;
};
