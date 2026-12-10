const express = require('express');
const router = express.Router();
const db = require('../models');
const Services = db.Services;
const auth = require('./auth').auth;
const adminAuth = require('./auth').adminAuth;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { importHandler } = require('../helpers/importCommon');
const { makeServiceImport } = require('../helpers/importServices');
const { cleanPrefix, PREFIX_ERROR } = require('../helpers/numbering');

/*
 * Services tree. `hasChild` is derived: it is recomputed from the data after every create,
 * update and delete (any value sent by clients is ignored), so the kiosk always knows which
 * services are folders.
 *
 * picturePath: '' (automatic icon), 'icon:<name>' (built-in icon), '/gallery/<file>' or an http(s) URL.
 */

const { cleanPicturePath, sameCode, syncHasChild, openTicketCount, destroyServices, removeFromAgents } = require('../helpers/serviceTree');

/** General description fallback: the backend column must not be empty. */
const fallbackDescription = (...candidates) => candidates.find(v => v && String(v).trim()) || 'Service';

// Create a new service (admin only)
router.post('/', adminAuth, async (req, res) => {
    try {
        // INPUT VALIDATION
        const titleFR = (req.body.titleFR ?? req.body.title_fr ?? '').trim() || null;
        const titleMG = (req.body.titleMG ?? req.body.title_mg ?? '').trim() || null;
        const titleEN = (req.body.titleEN ?? req.body.title_en ?? '').trim() || null;
        const descFR = (req.body.descriptionFR ?? req.body.description_fr ?? '').trim() || null;
        const descMG = (req.body.descriptionMG ?? req.body.description_mg ?? '').trim() || null;
        const descEN = (req.body.descriptionEN ?? req.body.description_en ?? '').trim() || null;
        const description = (req.body.description ?? '').trim() || null;

        // 1. Require at least one title (descriptions are optional)
        if (!titleFR && !titleMG && !titleEN) {
            return res.status(400).json({ error: 'At least one title required (titleFR, titleMG, or titleEN)' });
        }

        // 2. Picture: automatic, built-in icon, gallery image or URL
        const picturePath = cleanPicturePath(req.body.picturePath);
        if (picturePath === undefined) {
            return res.status(400).json({ error: 'Invalid picture: use a built-in icon, a gallery image or an http(s) URL' });
        }

        // 3. Validate parent service exists (if provided)
        const parentCode = req.body.parent ?? null;
        if (parentCode) {
            const parentService = store.services.get(parentCode);
            if (!parentService) {
                return res.status(400).json({ error: `Parent service with code ${parentCode} does not exist` });
            }
        }
        
        // 4. Validate SLA exists (if provided)
        const slaID = req.body.slaID ?? null;
        if (slaID) {
            try {
                const sla = store.slas.get(slaID);
                if (!sla) {
                    return res.status(400).json({ error: `SLA with ID ${slaID} does not exist. Available SLAs: Please check /slas endpoint` });
                }
            } catch (slaError) {
                console.error('SLA validation error:', slaError);
                return res.status(500).json({ error: 'Error validating SLA' });
            }
        }
        
        // 5. Validate picture color format
        const pictureColor = req.body.pictureColor ?? '#4caf50';
        if (pictureColor && !/(^#[0-9A-F]{6}$)|(^#[0-9A-F]{8}$)/i.test(pictureColor)) {
            return res.status(400).json({ error: 'Picture color must be valid hex format (e.g., #4caf50)' });
        }
        
        // 6. Validate displayType enum
        const displayType = req.body.displayType ?? 'list';
        if (!['list', 'grid'].includes(displayType)) {
            return res.status(400).json({ error: 'Display type must be "list" or "grid"' });
        }

        // 7. Ticket number prefix: 1 to 3 letters, none by default
        const prefix = cleanPrefix(req.body.prefix);
        if (prefix === undefined) return res.status(400).json({ error: PREFIX_ERROR });

        const payload = {
            prefix,
            // accept camelCase or snake_case from clients
            title_fr: titleFR,
            title_mg: titleMG,
            title_en: titleEN,
            description_fr: descFR,
            description_mg: descMG,
            description_en: descEN,
            // legacy/general field (fallback)
            description: fallbackDescription(description, descFR, descEN, descMG, titleFR, titleEN, titleMG),
            // hierarchy (hasChild is derived below)
            parent: parentCode,
            hasChild: 'no',
            // SLA
            slaID: slaID,
            // Picture
            picturePath,
            pictureColor: pictureColor,
            displayType: displayType
        };

        const newService = await Services.create(payload);
        await syncHasChild([parentCode]);

        
        res.status(201).json(newService);
    } catch (error) {
        console.error('Service creation error:', {
            message: error.message,
            errors: error.errors ? error.errors.map(e => ({ field: e.path, message: e.message })) : [],
            fullError: error
        });
        res.status(500).json({ 
            error: error.message,
            details: error.errors ? error.errors.map(e => `${e.path}: ${e.message}`) : []
        });
    }
});

// Get all services (with caching)
router.get('/', async (req, res) => {
    try {
        res.send(store.services.all());
    } catch (err) {
        res.status(400).send(err);
    }
});

// Get a specific service by ID
router.get('/:id', async (req, res) => {
    try {
        const service = store.services.get(req.params.id);
        if (!service) return res.status(404).send('Service not found');
        res.send(service);
    } catch (err) {
        res.status(400).send(err);
    }
});

// Update a service (admin only)
router.put('/:id', adminAuth, async (req, res) => {
    try {
        const service = await Services.findByPk(req.params.id);
        if (!service) return res.status(404).json({ error: 'Service not found' });

        // INPUT VALIDATION
        const titleFR = req.body.titleFR !== undefined ? (req.body.titleFR ? (req.body.titleFR + '').trim() : null) : service.title_fr;
        const titleMG = req.body.titleMG !== undefined ? (req.body.titleMG ? (req.body.titleMG + '').trim() : null) : service.title_mg;
        const titleEN = req.body.titleEN !== undefined ? (req.body.titleEN ? (req.body.titleEN + '').trim() : null) : service.title_en;
        const descFR = req.body.descriptionFR !== undefined ? (req.body.descriptionFR ? (req.body.descriptionFR + '').trim() : null) : service.description_fr;
        const descMG = req.body.descriptionMG !== undefined ? (req.body.descriptionMG ? (req.body.descriptionMG + '').trim() : null) : service.description_mg;
        const descEN = req.body.descriptionEN !== undefined ? (req.body.descriptionEN ? (req.body.descriptionEN + '').trim() : null) : service.description_en;
        const description = req.body.description !== undefined ? (req.body.description ? (req.body.description + '').trim() : null) : service.description;
        
        // 1. Require at least one title (descriptions are optional)
        if (!titleFR && !titleMG && !titleEN) {
            return res.status(400).json({ error: 'At least one title required (titleFR, titleMG, or titleEN)' });
        }

        // 2. Picture: automatic, built-in icon, gallery image or URL
        const picturePath = req.body.picturePath !== undefined ? cleanPicturePath(req.body.picturePath) : service.picturePath;
        if (picturePath === undefined) {
            return res.status(400).json({ error: 'Invalid picture: use a built-in icon, a gallery image or an http(s) URL' });
        }

        // 3. Validate parent service exists and prevent circular reference (if changed)
        const newParent = req.body.parent !== undefined ? req.body.parent : service.parent;
        if (newParent) {
            const parentService = store.services.get(newParent);
            if (!parentService) {
                return res.status(400).json({ error: `Parent service with code ${newParent} does not exist` });
            }
            
            // Detect circular reference
            let current = parseInt(newParent);
            const visited = new Set();
            while (current) {
                if (visited.has(current)) {
                    return res.status(400).json({ error: 'Circular reference detected! Service cannot be parent of its own ancestor.' });
                }
                if (current === parseInt(req.params.id)) {
                    return res.status(400).json({ error: 'Circular reference detected! Service cannot be parent of its own ancestor.' });
                }
                visited.add(current);
                const parent = store.services.get(current);
                current = parent?.parent ? parseInt(parent.parent) : null;
            }
        }
        
        // 4. Validate SLA exists (if changed)
        const newSlaID = req.body.slaID !== undefined ? req.body.slaID : service.slaID;
        if (newSlaID) {
            const sla = store.slas.get(newSlaID);
            if (!sla) {
                return res.status(400).json({ error: `SLA with ID ${newSlaID} does not exist` });
            }
        }
        
        // 5. Validate picture color format
        const pictureColor = req.body.pictureColor !== undefined ? req.body.pictureColor : service.pictureColor;
        if (pictureColor && !/(^#[0-9A-F]{6}$)|(^#[0-9A-F]{8}$)/i.test(pictureColor)) {
            return res.status(400).json({ error: 'Picture color must be valid hex format (e.g., #4caf50)' });
        }
        
        // 6. Validate displayType enum
        const displayType = req.body.displayType !== undefined ? req.body.displayType : service.displayType;
        if (!['list', 'grid'].includes(displayType)) {
            return res.status(400).json({ error: 'Display type must be "list" or "grid"' });
        }

        // 7. Ticket number prefix (tickets already handed out keep theirs)
        const prefix = req.body.prefix !== undefined ? cleanPrefix(req.body.prefix) : service.prefix;
        if (prefix === undefined) return res.status(400).json({ error: PREFIX_ERROR });

        const oldParent = service.parent;

        // Update multilingual titles
        service.title_fr = titleFR;
        service.title_mg = titleMG;
        service.title_en = titleEN;
        // Update multilingual descriptions
        service.description_fr = descFR;
        service.description_mg = descMG;
        service.description_en = descEN;
        // Legacy/general description keeps working (never empty)
        service.description = fallbackDescription(description, descFR, descEN, descMG, titleFR, titleEN, titleMG);
        // Hierarchy (hasChild is derived below)
        service.parent = newParent || null;
        // SLA
        service.slaID = newSlaID;
        // Picture
        service.picturePath = picturePath;
        service.pictureColor = pictureColor;
        service.displayType = displayType;
        service.prefix = prefix;

        await service.save();
        await syncHasChild([oldParent, service.parent, service.serviceCode]);
        await service.reload(); // picks up hasChild (single-row read after a write)

        
        res.json(service);
    } catch (err) {
        console.error('Error updating service:', err);
        res.status(400).json({ error: err.message || 'Failed to update service' });
    }
});

// Delete a service (admin only)
router.delete('/:id', adminAuth, async (req, res) => {
    try {
        const service = await Services.findByPk(req.params.id);
        if (!service) return res.status(404).json({ error: 'Service not found' });

        // Check if this service is a parent of any other services
        const childServices = store.services.filter(s => sameCode(s.parent, req.params.id));
        
        if (childServices.length > 0) {
            return res.status(400).json({ 
                error: `Cannot delete service #${req.params.id} because it has ${childServices.length} child service(s). Delete children first.`,
                childCount: childServices.length
            });
        }

        // Customers still in the queue for it would be lost
        const code = Number(service.serviceCode);
        const open = openTicketCount([code]);
        if (open > 0) {
            return res.status(409).json({
                error: `Cannot delete service #${code}: ${open} ticket(s) are still waiting or being served for it. Close or transfer them first.`,
                openTickets: open,
            });
        }

        // Past tickets keep the id of the deleted service (helpers/serviceTree.js)
        const oldParent = service.parent;
        await destroyServices([code]);
        await removeFromAgents([code]);
        await syncHasChild([oldParent]);

        res.status(204).end();
    } catch (err) {
        console.error('Error deleting service:', err);
        res.status(500).json({ error: err.message || 'Failed to delete service' });
    }
});

// Get orphan services (services with no agents eligible to handle them)
router.get('/analytics/orphans', auth, async (req, res) => {
    try {
        const Agent = db.Agent;
        
        // Get all services (only leaf services - hasChild='no')
        const allServices = store.services.filter(s => s.hasChild === 'no');
        
        // Get all agents with their service lists
        const agents = store.agents.all();
        
        const orphanServices = [];
        
        // Check each service
        for (const service of allServices) {
            const serviceCode = service.serviceCode;
            let hasEligibleAgent = false;
            
            // Check if any agent can handle this service
            for (const agent of agents) {
                const regularServices = agent.serviceCodeList || [];
                const priorityServices = agent.priorityServiceCodeList || [];
                
                if (regularServices.includes(serviceCode) || priorityServices.includes(serviceCode)) {
                    hasEligibleAgent = true;
                    break;
                }
            }
            
            // If no agent can handle this service, it's orphan
            if (!hasEligibleAgent) {
                orphanServices.push({
                    serviceCode: service.serviceCode,
                    title_en: service.title_en,
                    title_fr: service.title_fr,
                    title_mg: service.title_mg,
                    description: service.description,
                    description_en: service.description_en,
                    description_fr: service.description_fr,
                    description_mg: service.description_mg
                });
            }
        }
        
        res.json({ 
            count: orphanServices.length,
            services: orphanServices 
        });
    } catch (err) {
        console.error('Error fetching orphan services:', err);
        res.status(500).json({ error: 'Failed to fetch orphan services' });
    }
});

// CSV import (admin): { rows, dryRun } -> per-row create / update / error (helpers/importServices.js)
const serviceImport = makeServiceImport({ cleanPicturePath, syncHasChild });
router.post('/import', adminAuth, importHandler(serviceImport));
router.serviceImport = serviceImport; // tests

/** Recompute hasChild for every service (run at startup to fix rows saved before it was derived). */
router.syncAllHasChild = async () => {
    const all = await Services.findAll({ attributes: ['serviceCode', 'parent', 'hasChild'], raw: true });
    const parents = new Set(all.map(s => s.parent).filter(p => p !== null && p !== undefined).map(Number));
    for (const s of all) {
        const hasChild = parents.has(Number(s.serviceCode)) ? 'yes' : 'no';
        if (s.hasChild !== hasChild) {
            await Services.update({ hasChild }, { where: { serviceCode: s.serviceCode } });
        }
    }
};

module.exports = router;
