import api from './api';

/**
 * Fetch list of all media files from the server
 * Returns: [{ filename: string, url: string, type: 'video' | 'image' }, ...]
 */
export const fetchMediaList = async () => {
  try {
    console.log('[mediaApi] Fetching media list...');
    const response = await api.get('/media-api/list');
    const mediaList = response.data || [];
    console.log('[mediaApi] Media list received:', mediaList.length, 'files');
    return mediaList;
  } catch (error) {
    console.error('[mediaApi] Error fetching media list:', error.message || error);
    return [];
  }
};

/**
 * Get full media URL from filename
 */
export const getMediaUrl = (filename) => {
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  const baseUrl = import.meta.env.VITE_API_URL || `http://${host}:3000`;
  return `${baseUrl}/media/${filename}`;
};
