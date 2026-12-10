import axios from 'axios';

const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
const baseURL = import.meta.env.VITE_API_URL || `http://${host}:3000`;
console.log('[api.js] Initializing axios with baseURL:', baseURL);

const api = axios.create({
    baseURL,
    headers: {
        'Content-Type': 'application/json',
    },
});

// Add auth token if it exists in localStorage
api.interceptors.request.use((config) => {
    const token = localStorage.getItem('token');
    if (token) {
        config.headers['x-auth-token'] = token;
    }
    console.log('[api.js] Request:', config.method.toUpperCase(), config.url);
    return config;
});

// Add response logging
api.interceptors.response.use(
    (response) => {
        console.log('[api.js] Response:', response.status, response.config.url);
        return response;
    },
    (error) => {
        console.error('[api.js] Response error:', error.message, error.config?.url);
        return Promise.reject(error);
    }
);

export default api;
