const express = require('express');
const router = express.Router();
const db = require('../models');
const SitePreference = db.SitePreference;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { adminAuth } = require('../middleware/auth');
const { QUEUE_MODES } = require('../helpers/tokens');
const { NUMBERINGS } = require('../helpers/numbering');

// sanity check: model registered
if (!SitePreference) {
	console.error('SitePreference model is not registered in models/index.js');
	// export a minimal router that returns errors so server doesn't crash
	router.get('/', (req, res) => res.status(500).json({ error: 'SitePreference model not available' }));
	router.get('/:key', (req, res) => res.status(500).json({ error: 'SitePreference model not available' }));
	router.put('/:key', (req, res) => res.status(500).json({ error: 'SitePreference model not available' }));
	module.exports = router;
	return;
}

// SMS settings (sms_*) belong to the Pro SMS module: hidden, except the keys that module makes
// public while it is licensed (sms_enabled: the kiosk shows the phone number field). Without
// it the kiosk never asks for a number. Service templates (service_template:<id>) are admin data.
const modules = require('../helpers/modules');
const isHidden = (key) => (key.startsWith('sms_') && !modules.isPublicPreference(key)) || key.startsWith('service_template:');
const publicPreferences = (map) => Object.fromEntries(Object.entries(map).filter(([k]) => !isHidden(k)));

/**
 * GET /
 * returns all preferences as an object { key: value, ... } (with caching)
 */
router.get('/', async (req, res) => {
	try {
		res.json(publicPreferences(store.preferenceMap()));
	} catch (err) {
		console.error('Error fetching site preferences:', err);
		res.status(500).send({ error: 'Failed to fetch site preferences' });
	}
});

/**
 * GET /:key
 * returns a single preference value (with caching)
 */
router.get('/:key', async (req, res) => {
	try {
		const pref = store.preferences.get(req.params.key);
		if (!pref || isHidden(pref.key)) return res.status(404).json({ error: 'Preference not found' });
		res.json({ key: pref.key, value: pref.value });
	} catch (err) {
		console.error('Error fetching site preference:', err);
		res.status(500).send({ error: 'Failed to fetch site preference' });
	}
});

/**
 * PUT /:key
 * body: { value: "..." }
 * creates or updates a preference
 */
router.put('/:key', adminAuth, async (req, res) => {
	try {
		const key = req.params.key;
		if (!key) return res.status(400).json({ error: 'Key is required' });
		if (isHidden(key)) return res.status(400).json({ error: 'SMS settings are saved on the SMS page (PUT /sms/settings)' });

		let value = req.body && req.body.value !== undefined ? String(req.body.value) : null;
		if (key === 'queueMode') {
			value = String(value ?? '').trim().toLowerCase();
			if (!QUEUE_MODES.includes(value)) {
				return res.status(400).json({ error: `queueMode must be one of: ${QUEUE_MODES.join(', ')}` });
			}
		}
		if (key === 'ticketNumbering' && !NUMBERINGS.includes(value)) {
			return res.status(400).json({ error: `ticketNumbering must be one of: ${NUMBERINGS.join(', ')}` });
		}
		await SitePreference.upsert({ key, value }); // the upsert hook refreshes memory
		
		res.json({ key, value });
	} catch (err) {
		console.error('Error upserting site preference:', err);
		res.status(500).send({ error: 'Failed to save site preference' });
	}
});

module.exports = router;
