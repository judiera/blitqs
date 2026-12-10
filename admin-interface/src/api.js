import axios from 'axios';

const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
const API_BASE = process.env.REACT_APP_API_URL || `http://${host}:3000`;

const api = axios.create({
  baseURL: API_BASE,
  // you can add headers or interceptors here if needed
});

/**
 * Image path stored in the preferences -> URL to show. Files uploaded to the backend
 * (/branding/..., /gallery/...) are served by the API, not by this app.
 */
export function assetUrl(path) {
  const p = (path || '').trim();
  return /^\/(branding|gallery)\//.test(p) ? `${API_BASE}${p}` : p;
}

/** User manual and white paper, served by the API at /docs (admin menu "About"). */
export const docsUrl = (file) => `${API_BASE}/docs/${file}`;

// Demo mode switched on or off (server restarted on another database): this session is no longer valid there
api.interceptors.response.use(undefined, (error) => {
  const res = error.response;
  if (res && res.status === 401 && typeof res.data === 'string' && res.data.startsWith('Session opened in another mode')) {
    localStorage.removeItem('token');
    delete api.defaults.headers.common['x-auth-token'];
    if (typeof window !== 'undefined') window.location.assign('/welcome?stay');
  }
  return Promise.reject(error);
});

// set auth token on the axios instance
export function setAuthToken(token) {
  if (token) {
    api.defaults.headers.common['x-auth-token'] = token;
  } else {
    delete api.defaults.headers.common['x-auth-token'];
  }
}

export function getToken() {
  return localStorage.getItem('token');
}

// simple JWT decode (payload) without verification — used client-side only
export function decodeToken(token) {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(atob(payload).split('').map(function(c) {
      return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
    return JSON.parse(json);
  } catch (err) {
    return null;
  }
}

/**
 * User-friendly error messages mapping
 * Maps HTTP status codes and error types to user-friendly messages
 */
const ERROR_MESSAGES = {
  400: 'Invalid request. Please check your input and try again.',
  401: 'Your session has expired. Please log in again.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested resource was not found.',
  409: 'This resource already exists or there is a conflict.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'Server error. Please try again later.',
  503: 'Service is temporarily unavailable. Please try again later.',
  'NETWORK_ERROR': 'Network error. Please check your connection and try again.',
  'TIMEOUT': 'Request timeout. Please check your connection and try again.',
  'CANCEL': 'Request was cancelled.',
};

/**
 * Parse error response and return user-friendly message
 * @param {Error} error - Axios error object
 * @returns {string} User-friendly error message
 */
export function getErrorMessage(error) {
  if (!error) return ERROR_MESSAGES[500];

  // Handle timeout
  if (error.code === 'ECONNABORTED') {
    return ERROR_MESSAGES['TIMEOUT'];
  }

  // Handle network errors
  if (!error.response) {
    if (error.message === 'cancel') {
      return ERROR_MESSAGES['CANCEL'];
    }
    return ERROR_MESSAGES['NETWORK_ERROR'];
  }

  // Handle HTTP errors
  const status = error.response.status;
  const data = error.response.data;

  // Check for custom error message from server
  if (data && typeof data === 'object') {
    if (data.message) return data.message;
    if (data.error) return data.error;
  }

  // Use status-based message
  return ERROR_MESSAGES[status] || ERROR_MESSAGES[500];
}

/**
 * Enhanced API request with error handling
 * Automatically handles common errors and provides user-friendly messages
 */
export function createApiHandler() {
  return {
    /**
     * GET request with error handling
     */
    get: async (url, config = {}) => {
      try {
        const response = await api.get(url, config);
        return { success: true, data: response.data, status: response.status };
      } catch (error) {
        return {
          success: false,
          error: getErrorMessage(error),
          status: error.response?.status,
          originalError: error
        };
      }
    },

    /**
     * POST request with error handling
     */
    post: async (url, data, config = {}) => {
      try {
        const response = await api.post(url, data, config);
        return { success: true, data: response.data, status: response.status };
      } catch (error) {
        return {
          success: false,
          error: getErrorMessage(error),
          status: error.response?.status,
          originalError: error
        };
      }
    },

    /**
     * PUT request with error handling
     */
    put: async (url, data, config = {}) => {
      try {
        const response = await api.put(url, data, config);
        return { success: true, data: response.data, status: response.status };
      } catch (error) {
        return {
          success: false,
          error: getErrorMessage(error),
          status: error.response?.status,
          originalError: error
        };
      }
    },

    /**
     * DELETE request with error handling
     */
    delete: async (url, config = {}) => {
      try {
        const response = await api.delete(url, config);
        return { success: true, data: response.data, status: response.status };
      } catch (error) {
        return {
          success: false,
          error: getErrorMessage(error),
          status: error.response?.status,
          originalError: error
        };
      }
    }
  };
}

// Create global API handler instance
export const apiHandler = createApiHandler();
// initialize auth header from localStorage if present
const existingToken = getToken();
if (existingToken) setAuthToken(existingToken);

export default api;