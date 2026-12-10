const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const app = express();
const port = process.env.VOICE_PORT || 3100;
const ttsEngine = 'sapi';

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.json());

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok',
    service: 'voice-service',
    port: port,
    platform: process.platform
  });
});

/**
 * Stream voice audio from server
 * GET /voice/speak?text=...&lang=fr
 * Returns: Audio stream (WAV format)
 */
app.get('/voice/speak', (req, res) => {
  try {
    const { text } = req.query;
    
    if (!text || text.trim().length === 0) {
      return res.status(400).json({ error: 'Parameter "text" is required' });
    }

    console.log(`[Voice] Speak request: "${text}" (engine=sapi)`);
    return generateSapiSpeech(text, res);

  } catch (error) {
    console.error('[Voice] Error:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: error.message });
    }
  }
});

// Generate speech using Windows SAPI (offline voices)
function generateSapiSpeech(text, res) {
  if (process.platform !== 'win32') {
    if (!res.headersSent) {
      return res.status(500).json({ error: 'SAPI available only on Windows' });
    }
    return;
  }

  const voiceName = process.env.SAPI_VOICE_NAME || '';
  const rateRaw = Number.isFinite(Number(process.env.SAPI_RATE)) ? Number(process.env.SAPI_RATE) : 0;
  const rate = Math.max(-10, Math.min(10, parseInt(rateRaw, 10) || 0));
  const tempFile = path.join(os.tmpdir(), `sapi_${Date.now()}.wav`);
  const tempScript = path.join(os.tmpdir(), `sapi_script_${Date.now()}.ps1`);

  // PowerShell script writes text to WAV via SAPI; parameters bound via -File
  const psScript = `
param(
  [Parameter(Mandatory=$true)][string]$text,
  [string]$voiceName,
  [Parameter(Mandatory=$true)][string]$outPath,
  [int]$rate = 0
)
$ErrorActionPreference = 'Stop'
$voice = New-Object -ComObject SAPI.SpVoice
$stream = New-Object -ComObject SAPI.SpFileStream
$format = New-Object -ComObject SAPI.SpAudioFormat
$format.Type = 22  # SAFT22kHz16BitMono
$stream.Format = $format
$stream.Open($outPath, 3, $false)
$voice.AudioOutputStream = $stream
if ($voiceName) {
  $match = $voice.GetVoices() | Where-Object { $_.GetDescription() -like "*$voiceName*" } | Select-Object -First 1
  if ($match) { $voice.Voice = $match }
}
try { $voice.Rate = [int]$rate } catch {}
$voice.Volume = 100
[void]$voice.Speak($text)
$stream.Close()
`;

  try {
    fs.writeFileSync(tempScript, psScript, 'utf8');
  } catch (err) {
    console.error('[Voice] Failed to write temp SAPI script:', err.message);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Failed to prepare SAPI script', details: err.message });
    }
    return;
  }

  const psArgs = [
    '-NoLogo',
    '-NoProfile',
    '-File',
    tempScript,
    text,
    voiceName,
    tempFile,
    String(rate)
  ];

  console.log('[Voice] Using SAPI voice:', voiceName || '(default)', 'rate:', rate);

  const proc = spawn('powershell.exe', psArgs);
  let stderrBuf = '';

  proc.stderr.on('data', (data) => {
    stderrBuf += data.toString();
  });

  proc.on('error', (err) => {
    console.error('[Voice] SAPI spawn error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'SAPI not available', details: err.message });
    }
  });

  proc.on('close', (code) => {
    try { fs.unlinkSync(tempScript); } catch (e) { /* ignore */ }
    if (code !== 0) {
      console.error('[Voice] SAPI exited with code', code, stderrBuf.trim());
      if (!res.headersSent) {
        res.status(500).json({ error: `SAPI failed (code ${code})`, details: stderrBuf.trim() });
      }
      return;
    }

    if (!fs.existsSync(tempFile)) {
      console.error('[Voice] SAPI output file missing');
      if (!res.headersSent) {
        res.status(500).json({ error: 'SAPI output file not created' });
      }
      return;
    }

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Disposition', 'inline');

    const stream = fs.createReadStream(tempFile);
    stream.on('end', () => {
      try { fs.unlinkSync(tempFile); } catch (e) { console.warn('[Voice] Could not delete temp file', tempFile); }
    });
    stream.pipe(res);
  });
}

/**
 * Test endpoint - play a simple announcement
 */
app.get('/voice/test', (req, res) => {
  const { lang = 'fr' } = req.query;
  const testTexts = {
    'fr': 'Bienvenue au service de synthèse vocale. Test numéro un.',
    'en': 'Welcome to the voice synthesis service. Test number one.',
    'es': 'Bienvenido al servicio de síntesis de voz. Prueba número uno.',
    'mg': 'Welkom sa serbisyo ng voice synthesis. Subok numero uno.'
  };
  
  const text = testTexts[lang] || testTexts['fr'];
  res.redirect(`/voice/speak?text=${encodeURIComponent(text)}&lang=${lang}`);
});

/**
 * List supported languages
 */
app.get('/voice/languages', (req, res) => {
  res.json({
    platform: process.platform,
    languages: [
      { code: 'fr', name: 'French', native: 'Français' },
      { code: 'en', name: 'English', native: 'English' },
      { code: 'es', name: 'Spanish', native: 'Español' },
      { code: 'de', name: 'German', native: 'Deutsch' },
      { code: 'mg', name: 'Malagasy', native: 'Malagasy' },
      { code: 'pt', name: 'Portuguese', native: 'Português' },
      { code: 'it', name: 'Italian', native: 'Italiano' },
      { code: 'nl', name: 'Dutch', native: 'Nederlands' },
      { code: 'ja', name: 'Japanese', native: '日本語' },
      { code: 'zh', name: 'Chinese', native: '中文' }
    ]
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    available: [
      'GET /health',
      'GET /voice/speak?text=...&lang=fr',
      'GET /voice/test?lang=fr',
      'GET /voice/languages'
    ]
  });
});

// Start server
app.listen(port, () => {
  console.log(`\n🎤 Voice Service listening on port ${port}`);
  console.log(`📍 http://localhost:${port}`);
  console.log(`🔊 TTS Engine: ${ttsEngine}`);
  console.log(`💻 Platform: ${process.platform}`);
  console.log(`\n📚 API Endpoints:`);
  console.log(`   GET  /health                              - Service status`);
  console.log(`   GET  /voice/speak?text=...&lang=fr        - Stream audio (WAV)`);
  console.log(`   GET  /voice/test?lang=fr                  - Test announcement`);
  console.log(`   GET  /voice/languages                     - Supported languages`);
  console.log(`\n💡 Example:`);
  console.log(`   http://localhost:${port}/voice/speak?text=Hello%20World&lang=en`);
  console.log('\n');
});
