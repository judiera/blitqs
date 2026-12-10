/*
 * Call announcements: a chime, a spoken text, or the chime followed by the spoken text.
 *
 * - Chimes are synthesized (Web Audio), no audio file needed.
 * - Speech is real-time and offline: the browser's speechSynthesis speaks directly with a voice
 *   installed on the display PC (Windows voices such as "Microsoft Hortense"). No audio file,
 *   no server, no network. Online voices (e.g. Edge "Natural" voices) are never used.
 * - Announcements are queued so they never overlap, and each call is announced once even if
 *   several widgets show it.
 *
 * Browsers block audio until the page has been interacted with. On a display PC, start the
 * browser with --autoplay-policy=no-user-gesture-required (or click the screen once).
 * More French / English voices: Windows Settings > Time & language > Speech > Add voices.
 *
 * Android: the system text-to-speech engine speaks (Settings > System > Languages > Text-to-speech;
 * download the French voice pack there to speak without network). The screen must be tapped
 * once after it opens: Android has no way to allow sound without a touch.
 */

export const ANNOUNCE_OPTIONS = [
  { value: 'none', label: 'None (silent)' },
  { value: 'chime', label: 'Chime only' },
  { value: 'voice', label: 'Voice only' },
  { value: 'both', label: 'Chime, then voice' },
];

export const CHIME_OPTIONS = [
  { value: 'twoTone', label: 'Ding-dong (2 tones)' },
  { value: 'threeTone', label: 'Ding-dong-ding (3 tones)' },
  { value: 'rising', label: 'Rising (4 tones)' },
  { value: 'bell', label: 'Bell' },
];

const synth = () => (typeof window !== 'undefined' ? window.speechSynthesis : null);

/*
 * Android: voices come from the system text-to-speech engine (Google TTS), which uses its
 * downloaded offline voice packs, but Chrome often reports them as localService: false.
 * So on Android every system voice is usable; on Windows only offline voices are.
 */
const IS_ANDROID = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
const usable = (v) => IS_ANDROID || v.localService;

/** Voices usable on this device. The list can be empty until the browser has loaded it. */
export const offlineVoices = () => (synth()?.getVoices() || []).filter(usable);

/** Options for the editor's "Voice" field: automatic, then every usable voice of this device. */
export const voiceOptions = () => [
  { value: '', label: 'Automatic (offline voice for the language)' },
  ...offlineVoices().map(v => ({ value: v.name, label: `${v.name} (${v.lang})` })),
];

// Chrome fills the voice list asynchronously: wait for it once (max 3 s)
let voicesLoaded = null;
function loadVoices() {
  const s = synth();
  if (!s) return Promise.resolve([]);
  if (s.getVoices().length) return Promise.resolve(s.getVoices());
  if (!voicesLoaded) {
    voicesLoaded = new Promise((resolve) => {
      const done = () => resolve(s.getVoices());
      s.addEventListener('voiceschanged', done, { once: true });
      setTimeout(done, 3000);
    });
  }
  return voicesLoaded;
}
if (synth()) loadVoices(); // start loading at page load, so the first call is not delayed

/*
 * Browsers (always on Android, where no autoplay flag exists) block speech and sound until the
 * page is touched. The first tap / key press unlocks both with a silent utterance and by
 * resuming the audio context, so later calls are announced without interaction.
 */
let audioCtx = null;
if (typeof window !== 'undefined') {
  const unlock = () => {
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
    try {
      const s = synth();
      if (s) {
        const u = new SpeechSynthesisUtterance(' ');
        u.volume = 0;
        s.speak(u);
      }
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { /* no audio support */ }
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

// [frequency Hz, start s, duration s, partials (harmonic gains)]
const CHIMES = {
  twoTone: [[880, 0, 0.6], [660, 0.32, 0.7]],
  threeTone: [[784, 0, 0.5], [988, 0.3, 0.5], [1319, 0.6, 0.8]],
  rising: [[523, 0, 0.35], [659, 0.18, 0.35], [784, 0.36, 0.35], [1047, 0.54, 0.8]],
  bell: [[660, 0, 2.2, [1, 0.5, 0.25, 0.12]]],
};

const announced = new Set();
const listeners = new Set();
let announcing = false;

/**
 * Subscribe to "an announcement is playing" changes (e.g. to lower video sound meanwhile).
 * The callback gets true when a call announcement starts and false when the queue is done.
 * Returns an unsubscribe function.
 */
export function onAnnouncing(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
export const isAnnouncing = () => announcing;
const setAnnouncing = (value) => {
  if (announcing === value) return;
  announcing = value;
  listeners.forEach(cb => { try { cb(value); } catch { /* listener error */ } });
};
const queue = [];
let playing = false;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function playChime(kind = 'twoTone', volume = 0.8) {
  const notes = CHIMES[kind] || CHIMES.twoTone;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + 0.02;
    const peak = 0.35 * Math.max(0, Math.min(1, volume));
    let end = 0;
    notes.forEach(([freq, offset, dur, partials = [1]]) => {
      partials.forEach((g, i) => {
        if (!peak || !g) return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq * (i + 1);
        gain.gain.setValueAtTime(0.0001, t0 + offset);
        gain.gain.exponentialRampToValueAtTime(peak * g, t0 + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + dur);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t0 + offset);
        osc.stop(t0 + offset + dur + 0.05);
      });
      end = Math.max(end, offset + dur);
    });
    return sleep(end * 1000 + 250);
  } catch {
    return Promise.resolve();
  }
}

const VOICE_LANG = { fr: 'fr', en: 'en', mg: 'fr' }; // no Malagasy voices: French reads it best

/** The chosen usable voice if installed here, else the first usable voice for the language. */
function pickVoice(voices, name, lang) {
  const local = voices.filter(usable);
  const chosen = name && local.find(v => v.name === name);
  if (chosen) return chosen;
  const wanted = VOICE_LANG[lang] || 'fr';
  // Android may write languages as "fr_FR" or "fr-FR"
  return local.find(v => v.lang.toLowerCase().replace('_', '-').startsWith(wanted)) || null;
}

const warned = new Set();

/*
 * BlitQS Android app (blitqs_android/): the page runs in the app's web view, which has no
 * speechSynthesis. The app speaks with Android's offline voice instead and calls
 * window.__blitqsTtsDone(id, ok) when the sentence ends.
 */
const androidApp = () => (typeof window !== 'undefined' && window.BlitQSAndroid?.speak ? window.BlitQSAndroid : null);
const appPending = new Map();
let appSeq = 0;
if (typeof window !== 'undefined') {
  window.__blitqsTtsDone = (id, ok) => {
    const done = appPending.get(id);
    appPending.delete(id);
    if (done) done(!!ok);
  };
}

function speakInApp(app, text, lang, volume) {
  return new Promise((resolve) => {
    const id = `call-${++appSeq}`;
    const timer = setTimeout(() => { appPending.delete(id); resolve(false); }, 20000); // never block the queue
    appPending.set(id, (ok) => { clearTimeout(timer); resolve(ok); });
    let started = false;
    try { started = app.speak(text, VOICE_LANG[lang] || 'fr', Math.max(0, Math.min(1, volume)), id); } catch { /* bridge error */ }
    if (!started) {
      clearTimeout(timer);
      appPending.delete(id);
      if (!warned.has(`app-${lang}`)) {
        warned.add(`app-${lang}`);
        console.warn(`[announce] The BlitQS app has no offline voice for "${lang}". Install it from the app's settings (Back button).`);
      }
      resolve(false);
    }
  });
}

/** True when the page runs in the BlitQS Android app (full screen and sound are handled there). */
export const inAndroidApp = () => !!androidApp();

async function speak(text, lang, voiceName, volume) {
  const app = androidApp();
  if (app) return text ? speakInApp(app, text, lang, volume) : false;
  const s = synth();
  if (!s || !text) return false;
  const voice = pickVoice(await loadVoices(), voiceName, lang);
  // Android may list no voices at all to the page: the system engine still speaks with u.lang
  if (!voice && !IS_ANDROID) {
    // Never fall back to an online voice: stay silent and say why (once)
    if (!warned.has(lang)) {
      warned.add(lang);
      console.warn(`[announce] No offline voice for "${lang}" on this PC. Add one in Windows Settings > Time & language > Speech.`);
    }
    return false;
  }
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = { fr: 'fr-FR', en: 'en-US' }[VOICE_LANG[lang] || 'fr'];
    }
    u.volume = Math.max(0, Math.min(1, volume));
    u.rate = 0.95;
    const timer = setTimeout(() => { s.cancel(); resolve(false); }, 20000); // never block the queue
    u.onend = () => { clearTimeout(timer); resolve(true); };
    u.onerror = () => { clearTimeout(timer); resolve(false); };
    // Clear a synthesizer left stuck by the browser. Only when busy: on Chrome for Android,
    // speak() right after cancel() drops the utterance.
    if (s.speaking || s.pending) s.cancel();
    s.speak(u);
  });
}

async function runJob(job) {
  const { mode, chimeSound, volume, voiceName, text, lang, repeat } = job;
  if (mode === 'chime' || mode === 'both') await playChime(chimeSound, volume);
  if ((mode === 'voice' || mode === 'both') && text) {
    for (let i = 0; i < repeat; i++) {
      if (i > 0) await sleep(700);
      if (!(await speak(text, lang, voiceName, volume))) break;
    }
  }
}

async function drain() {
  if (playing) return;
  playing = true;
  setAnnouncing(true);
  while (queue.length) {
    await runJob(queue.shift());
  }
  playing = false;
  setAnnouncing(false);
}

function enqueue(opts) {
  const job = {
    mode: opts.mode || 'chime',
    chimeSound: opts.chimeSound || 'twoTone',
    volume: (opts.volume ?? 80) / 100,
    voiceName: opts.voiceName || '',
    text: opts.text || '',
    lang: opts.lang || 'fr',
    repeat: Math.max(1, Math.min(3, parseInt(opts.repeat, 10) || 1)),
  };
  if (job.mode === 'none') return;
  queue.push(job);
  drain();
}

/**
 * Announce a call once. `key` identifies the call (ticket id + call time), so a recall is
 * announced again but two widgets showing the same call are not.
 * opts: { mode: 'none'|'chime'|'voice'|'both', chimeSound, volume 0-100,
 *         voiceName ('' = automatic offline voice for lang), text, lang, repeat 1-3 }
 */
export function announceCall(key, opts = {}) {
  if (!key || announced.has(key)) return;
  announced.add(key);
  if (announced.size > 500) announced.delete(announced.values().next().value);
  enqueue(opts);
}

/** Play an announcement now (editor "Test" button). Also unlocks audio for the page. */
export function testAnnouncement(opts = {}) {
  enqueue(opts);
}

/** Announcement mode; layouts saved before the `announce` option used two switches. */
export const resolveAnnounce = ({ announce, chime = true, voice = false }) => {
  if (['none', 'chime', 'voice', 'both'].includes(announce)) return announce;
  if (voice) return chime ? 'both' : 'voice';
  return chime ? 'chime' : 'none';
};

export const fillTemplate = (template, values) =>
  (template || '').replace(/\{(\w+)\}/g, (_, k) => (values[k] ?? '').toString());

/**
 * Text spoken for a call: <C> is the counter name, <T> the ticket number,
 * e.g. "Ticket numéro <T>, <C>". The older {counter} / {number} keep working.
 */
export const callText = (template, { number, counter }) =>
  fillTemplate((template || '').replace(/<T>/gi, '{number}').replace(/<C>/gi, '{counter}'), { number, counter });
