/**
 * One heavy data job at a time (imports, restores, backups, and the Pro resets).
 * exclusive(res, 'a restore', async () => { ... }) answers 409 while another job runs.
 */
let busy = null;

async function exclusive(res, what, job) {
    if (busy) return res.status(409).json({ error: `Please wait: ${busy} is still running` });
    busy = what;
    try {
        return await job();
    } finally {
        busy = null;
    }
}

module.exports = { exclusive, isBusy: () => busy };
