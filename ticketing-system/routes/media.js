const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const authRouter = require('./auth');
const auth = authRouter.auth;

const { paths } = require('../config');
const MEDIA_DIR = paths.media;
const GALLERY_DIR = paths.gallery;

// Ensure directories exist
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}
if (!fs.existsSync(GALLERY_DIR)) {
  fs.mkdirSync(GALLERY_DIR, { recursive: true });
}

// Configure multer storage for media
const mediaStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, MEDIA_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const name = `${base}_${Date.now()}${ext}`;
    cb(null, name);
  }
});

// Configure multer storage for gallery
const galleryStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, GALLERY_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const name = `${base}_${Date.now()}${ext}`;
    cb(null, name);
  }
});

// Multer configuration (accepts both video and images for media, only images for gallery)
const mediaUpload = multer({
  storage: mediaStorage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.mp4', '.webm', '.ogg', '.mov', '.m4v', '.jpg', '.jpeg', '.png', '.gif'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'));
    }
  }
});

const galleryUpload = multer({
  storage: galleryStorage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB for images
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (jpg, png, gif, webp) are supported'));
    }
  }
});

// List media files (for main screen)
router.get('/list', async (req, res) => {
  try {
    const files = fs.readdirSync(MEDIA_DIR);
    const list = files.map(f => {
      const ext = path.extname(f).toLowerCase();
      const type = ['.mp4', '.webm', '.ogg', '.mov', '.m4v'].includes(ext) ? 'video' : 'image';
      return { filename: f, url: `/media/${f}`, type };
    });
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: 'Failed to list media' });
  }
});

// Upload media (protected)
router.post('/upload', auth, mediaUpload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });
    const ext = path.extname(file.filename).toLowerCase();
    const type = ['.mp4', '.webm', '.ogg', '.mov', '.m4v'].includes(ext) ? 'video' : 'image';
    res.status(201).json({ filename: file.filename, url: `/media/${file.filename}`, type });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Upload failed' });
  }
});

// Delete media (protected)
router.delete('/:filename', auth, async (req, res) => {
  try {
    const unsafeName = req.params.filename;
    const safeName = path.basename(unsafeName);
    const targetPath = path.join(MEDIA_DIR, safeName);

    if (!fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    fs.unlinkSync(targetPath);
    res.json({ success: true, filename: safeName });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Delete failed' });
  }
});

// Gallery endpoints (for service pictures)
// List gallery images
router.get('/gallery/list', async (req, res) => {
  try {
    const files = fs.readdirSync(GALLERY_DIR);
    const list = files.map(f => {
      const ext = path.extname(f).toLowerCase();
      return { filename: f, url: `/gallery/${f}`, type: 'image' };
    });
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: 'Failed to list gallery' });
  }
});

// Upload gallery image (protected, images only)
router.post('/gallery/upload', auth, galleryUpload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });
    res.status(201).json({ filename: file.filename, url: `/gallery/${file.filename}`, type: 'image' });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Upload failed' });
  }
});

// Delete gallery image (protected)
router.delete('/gallery/:filename', auth, async (req, res) => {
  try {
    const unsafeName = req.params.filename;
    const safeName = path.basename(unsafeName);
    const targetPath = path.join(GALLERY_DIR, safeName);

    if (!fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    fs.unlinkSync(targetPath);
    res.json({ success: true, filename: safeName });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Delete failed' });
  }
});

module.exports = router;