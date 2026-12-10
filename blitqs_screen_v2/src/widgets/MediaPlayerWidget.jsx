import React, { useState, useEffect, useRef } from 'react';
import './MediaPlayerWidget.css';
import { fetchMediaList, getMediaUrl } from '../utils/mediaApi';
import { isAnnouncing, onAnnouncing } from '../utils/announce';

/**
 * MediaPlayerWidget
 * Props:
 *   src: string (media URL) - if provided, plays single media
 *   type: 'video' | 'image'
 *   width: number
 *   height: number
 *   autoPlay: boolean (for video)
 *   loop: boolean (for video)
 *   controls: boolean (for video)
 *   playlistMode: boolean - if true, fetches and cycles through all media from API
 *   slideInterval: number - milliseconds between media changes (default 5000)
 *   muted: boolean - play videos without sound (default true)
 *   volume: number 0-100 - video volume when not muted
 *   duckOnCall: boolean - lower the video sound while a call is announced (Now serving widget)
 *   duckVolume: number 0-100 - video volume during an announcement
 */
const MediaPlayerWidget = ({
  src = '',
  type = 'image',
  width = 320,
  height = 180,
  autoPlay = false,
  loop = false,
  controls = true,
  playlistMode = true,
  slideInterval = 15000, // default 15s for photos
  muted = true,
  volume = 70,
  duckOnCall = true,
  duckVolume = 10,
  style = {},
}) => {
  const [playlist, setPlaylist] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [currentMedia, setCurrentMedia] = useState({ url: src, type });
  const imageTimer = useRef(null);
  const videoRef = useRef(null);
  const [ducked, setDucked] = useState(isAnnouncing);

  // Follow call announcements (lower the sound while one is playing)
  useEffect(() => {
    const unsubscribe = onAnnouncing(setDucked);
    return () => { unsubscribe(); };
  }, []);

  // Apply mute / volume to the current video, with a short fade
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    video.muted = !!muted;
    const level = Math.max(0, Math.min(100, Number(volume) || 0));
    const target = (duckOnCall && ducked ? Math.min(level, Math.max(0, Number(duckVolume) || 0)) : level) / 100;
    const start = video.volume;
    const steps = 8;
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      video.volume = Math.max(0, Math.min(1, start + ((target - start) * i) / steps));
      if (i >= steps) clearInterval(id);
    }, 40);
    return () => clearInterval(id);
  }, [muted, volume, duckOnCall, duckVolume, ducked, currentMedia]);

  // Start videos; if the browser refuses to autoplay with sound, play muted instead of freezing
  useEffect(() => {
    const video = videoRef.current;
    if (!video || currentMedia?.type !== 'video' || !autoPlay) return;
    video.play().catch((err) => {
      if (err?.name === 'NotAllowedError' && !video.muted) {
        console.warn('[MediaPlayerWidget] Autoplay with sound blocked by the browser; playing muted. Start the browser with --autoplay-policy=no-user-gesture-required to allow sound.');
        video.muted = true;
        video.play().catch(() => {});
      }
    });
  }, [currentMedia, autoPlay]);

  // Normalize any API relative path or filename into a full URL
  const resolveUrl = (input) => {
    if (!input) return '';
    const lowered = input.toLowerCase();
    if (lowered.startsWith('http://') || lowered.startsWith('https://') || lowered.startsWith('//') || lowered.startsWith('data:')) {
      return input;
    }
    // If user enters "/media/filename.ext" or just "filename.ext", convert via API base URL
    const cleaned = input.startsWith('/media/') ? input.replace('/media/', '') : input;
    return getMediaUrl(cleaned);
  };

  const goToIndex = (idx) => {
    setCurrentIndex(idx);
    setCurrentMedia(playlist[idx]);
  };

  const goToNext = () => {
    if (!playlist || playlist.length === 0) return;
    const nextIndex = (currentIndex + 1) % playlist.length;
    goToIndex(nextIndex);
  };

  // Fetch media list if in playlist mode
  useEffect(() => {
    if (!playlistMode) return;

    const loadPlaylist = async () => {
      console.log('[MediaPlayerWidget] Fetching playlist...');
      const mediaList = await fetchMediaList();
      
      if (mediaList.length > 0) {
        const fullUrls = mediaList.map(m => ({
          url: getMediaUrl(m.filename),
          type: m.type,
          filename: m.filename
        }));
        setPlaylist(fullUrls);
        setCurrentIndex(0);
        setCurrentMedia(fullUrls[0]);
        console.log('[MediaPlayerWidget] Playlist loaded:', fullUrls.length, 'items');
      }
    };

    loadPlaylist();
  }, [playlistMode]);

  // Advance images after a duration; videos advance on ended
  useEffect(() => {
    // clear any pending timers when media changes
    if (imageTimer.current) {
      clearTimeout(imageTimer.current);
      imageTimer.current = null;
    }

    if (!playlistMode || playlist.length === 0) return;

    if (currentMedia?.type === 'image') {
      // use slideInterval as image duration (default 15s)
      imageTimer.current = setTimeout(() => {
        console.log('[MediaPlayerWidget] Advancing image after duration');
        goToNext();
      }, slideInterval);
    }

    return () => {
      if (imageTimer.current) clearTimeout(imageTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMedia, playlistMode, playlist.length, slideInterval]);

  // Use single src if not in playlist mode
  useEffect(() => {
    if (!playlistMode && src) {
      setCurrentMedia({ url: resolveUrl(src), type });
    }
  }, [src, type, playlistMode]);

  return (
    <div className="media-player-widget" style={{ width, height, ...style }}>
      {!currentMedia?.url ? (
        <div style={{ width: '100%', height: '100%', background: '#000' }} />
      ) : currentMedia.type === 'video' ? (
        <video
          ref={videoRef}
          key={currentMedia.url}
          src={currentMedia.url}
          width={width}
          height={height}
          autoPlay={autoPlay}
          muted={!!muted}
          playsInline
          loop={loop && (!playlistMode || playlist.length <= 1)}
          controls={controls}
          onEnded={goToNext}
          onError={goToNext}
          style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000' }}
        />
      ) : (
        <img
          key={currentMedia.url}
          src={currentMedia.url}
          width={width}
          height={height}
          alt="media"
          style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000' }}
        />
      )}
    </div>
  );
};

export default MediaPlayerWidget;
