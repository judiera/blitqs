const express = require('express');
const router = express.Router();
const db = require('../models');
const statusCode = db.StatusCode;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { adminAuth } = require('../middleware/auth');

// Create a new agent
router.post('/', adminAuth, async (req, res) => {
    try {
        console.log("Creating statuc code : " + req.body.description)
        const newStatus = await db.StatusCode.create({
            id: req.body.id,
            description: req.body.description
        });

        res.status(201).send(newStatus);
    } catch (err) {
        res.status(400).send(err);
    }
});

// Get all agents
router.get('/', async (req, res) => {
    try {
        res.send(store.statusCodes.all());
    } catch (err) {
        res.status(400).send(err);
    }
});

module.exports = router;
