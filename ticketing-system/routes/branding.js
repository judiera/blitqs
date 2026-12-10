/**
 * Company logo upload (admin): POST /branding/logo, multipart field "file".
 * PNG, JPEG or SVG, 2 MB max. The content is checked (not only the extension) and SVG files
 * with scripts, event handlers or external content are refused. Files are saved in
 * ticketing-system/branding/ and served at /branding/<file> (see blitqs2_server.js).
 *
 * Returns { url: '/branding/<file>' }. That path is relative to this API: the apps prefix it
 * with the API base before showing it (admin and kiosk usePreferences).
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { adminAuth } = require('../middleware/auth');

const { paths } = require('../config');
const BRANDING_DIR = paths.branding;
const MAX_BYTES = 2 * 1024 * 1024;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

const isPng = (b) => b.length > 8 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

// Anything that can run code or load other content inside an SVG
const SVG_FORBIDDEN = /<script|<foreignobject|<iframe|<embed|<object|<!entity|<!doctype|\bon[a-z]+\s*=|javascript:|data:text\/html|<use[^>]+href\s*=\s*["']\s*(?!#)|xlink:href\s*=\s*["']\s*(?!#|data:image\/)|<image[^>]+href\s*=\s*["']\s*(?!data:image\/)/i;

/** 'png' | 'jpg' | 'svg', or { error }. */
function detectType(buffer) {
    if (isPng(buffer)) return { ext: 'png' };
    if (isJpeg(buffer)) return { ext: 'jpg' };
    const text = buffer.toString('utf8');
    if (/<svg[\s>]/i.test(text.slice(0, 4096 * 4))) {
        if (SVG_FORBIDDEN.test(text)) return { error: 'This SVG contains scripts or external content and cannot be used. Export it again as a plain SVG, or use PNG.' };
        return { ext: 'svg' };
    }
    return { error: 'Only PNG, JPEG or SVG images are accepted' };
}

router.post('/logo', adminAuth, (req, res) => {
    upload.single('file')(req, res, (err) => {
        if (err) {
            const tooBig = err.code === 'LIMIT_FILE_SIZE';
            return res.status(400).json({ error: tooBig ? 'The logo is too large (2 MB max)' : err.message });
        }
        try {
            if (!req.file) return res.status(400).json({ error: 'No file received' });
            const { ext, error } = detectType(req.file.buffer);
            if (error) return res.status(400).json({ error });
            fs.mkdirSync(BRANDING_DIR, { recursive: true });
            const filename = `logo_${Date.now()}.${ext}`;
            fs.writeFileSync(path.join(BRANDING_DIR, filename), req.file.buffer);
            res.status(201).json({ url: `/branding/${filename}`, filename });
        } catch (e) {
            console.error('Logo upload failed:', e);
            res.status(500).json({ error: 'Could not save the logo' });
        }
    });
});

/** Static options for /branding: SVG files get a CSP that blocks any script, even if one slipped through. */
const staticOptions = {
    setHeaders(res, filePath) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (filePath.toLowerCase().endsWith('.svg')) {
            res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
        }
    },
};

module.exports = router;
module.exports.BRANDING_DIR = BRANDING_DIR;
module.exports.staticOptions = staticOptions;
module.exports.detectType = detectType;
