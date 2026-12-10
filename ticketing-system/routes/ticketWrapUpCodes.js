const express = require('express');
const router = express.Router();
const db = require('../models');
const { auth } = require('./auth');

const Ticket = db.Ticket;
const WrapUpCode = db.WrapUpCode;
const TicketWrapUpCode = db.TicketWrapUpCode;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write

/**
 * Add one or more wrap-up codes to a ticket
 * POST /tickets/:ticketID/wrapupcodes
 * Body: { wrapUpCodeIDs: [1, 2, 3] }
 */
router.post('/:ticketID/wrapupcodes', auth, async (req, res) => {
  try {
    const { ticketID } = req.params;
    const { wrapUpCodeIDs } = req.body;

    if (!Array.isArray(wrapUpCodeIDs) || wrapUpCodeIDs.length === 0) {
      return res.status(400).json({ error: 'wrapUpCodeIDs must be a non-empty array' });
    }

    const ticket = store.tickets.get(ticketID) || await Ticket.findByPk(ticketID, { attributes: ['id'] });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Verify all wrap-up codes exist
    const codes = wrapUpCodeIDs.filter(id => store.wrapUpCodes.has(id));

    if (codes.length !== wrapUpCodeIDs.length) {
      return res.status(400).json({ error: 'One or more wrap-up codes not found' });
    }

    // Add wrap-up codes (ignore duplicates via unique constraint)
    const results = [];
    for (const codeID of wrapUpCodeIDs) {
      try {
        const record = await TicketWrapUpCode.findOrCreate({
          where: { ticketID, wrapUpCodeID: codeID }
        });
        results.push(record[0]);
      } catch (err) {
        // Ignore duplicate constraint errors
        console.log(`Wrap-up code ${codeID} already attached to ticket ${ticketID}`);
      }
    }

    res.json({ message: 'Wrap-up codes added', count: results.length });
  } catch (error) {
    console.error('Error adding wrap-up codes:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Remove wrap-up codes from a ticket
 * DELETE /tickets/:ticketID/wrapupcodes
 * Body: { wrapUpCodeIDs: [1, 2] } (empty or omitted = remove all)
 */
router.delete('/:ticketID/wrapupcodes', auth, async (req, res) => {
  try {
    const { ticketID } = req.params;
    const { wrapUpCodeIDs } = req.body;

    const ticket = await Ticket.findByPk(ticketID);
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    let deleted = 0;
    if (wrapUpCodeIDs && Array.isArray(wrapUpCodeIDs)) {
      // Remove specific wrap-up codes
      deleted = await TicketWrapUpCode.destroy({
        where: { ticketID, wrapUpCodeID: wrapUpCodeIDs }
      });
    } else {
      // Remove all wrap-up codes from ticket
      deleted = await TicketWrapUpCode.destroy({
        where: { ticketID }
      });
    }

    res.json({ message: 'Wrap-up codes removed', count: deleted });
  } catch (error) {
    console.error('Error removing wrap-up codes:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get all wrap-up codes for a ticket
 * GET /tickets/:ticketID/wrapupcodes
 */
router.get('/:ticketID/wrapupcodes', async (req, res) => {
  try {
    const { ticketID } = req.params;

    const wrapUpCodes = await Ticket.findByPk(ticketID, {
      attributes: [],
      include: [{
        association: 'wrapUpCodes',
        attributes: ['id', 'N1', 'N2', 'N3'],
        through: { attributes: [] }
      }]
    });

    if (!wrapUpCodes) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    res.json(wrapUpCodes.wrapUpCodes || []);
  } catch (error) {
    console.error('Error fetching wrap-up codes:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
