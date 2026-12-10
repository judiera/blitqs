# Voice Service

Standalone offline voice synthesis service using espeak for TTS (Text-To-Speech).

## Features

- ✅ **Offline** - No internet required, works completely locally
- ✅ **Multi-language** - French, English, Spanish, German, Malagasy, Portuguese, Italian, Dutch, Japanese, Chinese
- ✅ **Stream audio** - Direct WAV audio streaming to frontend
- ✅ **Lightweight** - Minimal dependencies, fast response
- ✅ **Reusable** - Can be used by multiple applications
- ✅ **Configurable** - Adjustable speed and amplitude

## Installation

### Prerequisites

**Windows:**
```powershell
# Option 1: Download espeak-ng binary from https://espeak.sourceforge.net
# Extract and add to PATH

# Option 2: Use Windows Subsystem for Linux (WSL)
wsl apt-get install espeak-ng
```

**Linux (Ubuntu/Debian):**
```bash
sudo apt-get update
sudo apt-get install espeak-ng
```

**macOS:**
```bash
brew install espeak-ng
```

### Install Service

```bash
cd voice-service
npm install
```

## Running

```bash
# Development (with auto-reload)
npm run dev

# Production
npm start
```

Service will start on port `3100` (or set `VOICE_PORT` env var)

## API Endpoints

### 1. Stream Voice Audio
```
GET /voice/speak?text=Hello&lang=en
```

**Parameters:**
- `text` (required) - Text to speak
- `lang` (optional) - Language code (default: 'fr')
  - `fr` - French
  - `en` - English
  - `es` - Spanish
  - `de` - German
  - `mg` - Malagasy
  - etc.
- `speed` (optional) - Speech speed 50-200 wpm (default: 150)
- `amplitude` (optional) - Volume 0-200 (default: 200)

**Returns:** WAV audio stream

**Example:**
```
http://localhost:3100/voice/speak?text=Ticket%205%20guichet%20ABC&lang=fr&speed=150
```

### 2. Test Endpoint
```
GET /voice/test?lang=fr
```

Plays a test announcement in the selected language.

### 3. List Supported Languages
```
GET /voice/languages
```

Returns JSON with all supported languages.

### 4. Health Check
```
GET /health
```

Returns service status and platform info.

## Frontend Integration

### React Example

```javascript
// Simple fetch and play
const playAnnouncement = async (text, lang = 'fr') => {
  try {
    const response = await fetch(
      `http://localhost:3100/voice/speak?text=${encodeURIComponent(text)}&lang=${lang}`
    );
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    await audio.play();
  } catch (error) {
    console.error('Error playing voice:', error);
  }
};

// Usage
playAnnouncement('Ticket 5. Guichet ABC', 'fr');
```

### With Queue Management

```javascript
const pendingQueue = [];
let isPlaying = false;

const enqueueAnnouncement = (text, lang = 'fr') => {
  pendingQueue.push({ text, lang });
  playNextInQueue();
};

const playNextInQueue = async () => {
  if (isPlaying || pendingQueue.length === 0) return;
  
  isPlaying = true;
  const { text, lang } = pendingQueue.shift();
  
  try {
    const response = await fetch(
      `http://localhost:3100/voice/speak?text=${encodeURIComponent(text)}&lang=${lang}`
    );
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    
    audio.onended = () => {
      isPlaying = false;
      playNextInQueue();
    };
    
    await audio.play();
  } catch (error) {
    console.error('Error:', error);
    isPlaying = false;
    playNextInQueue();
  }
};
```

## Troubleshooting

**Error: "TTS engine not installed"**
- Install espeak-ng for your operating system (see Installation section)
- Verify it's in PATH: `espeak-ng --version`

**Audio quality issues**
- Adjust `speed` parameter (50-200, default 150)
- Adjust `amplitude` parameter (0-200, default 200)

**Port already in use**
```bash
VOICE_PORT=3101 npm start
```

## Architecture

```
Frontend (React)
    ↓ HTTP GET
    ↓ /voice/speak?text=...&lang=fr
    ↓
Voice Service (Node.js)
    ↓ spawn process
    ↓
espeak-ng (TTS engine)
    ↓ generate WAV stream
    ↓
Voice Service (streams to client)
    ↓ HTTP response
    ↓
Frontend Audio Element
    ↓ plays audio
    ↓
Speaker 🔊
```

## Performance

- **Latency:** ~200-500ms (depends on text length)
- **Memory:** Minimal, processes spawn on-demand
- **CPU:** Brief spike during TTS generation
- **Network:** No external requests

## Future Enhancements

- [ ] Cache generated audio files
- [ ] Support audio format selection (MP3, OGG, etc.)
- [ ] Prometheus metrics for monitoring
- [ ] WebSocket for real-time announcements
- [ ] SSML support for advanced formatting

## License

MIT
