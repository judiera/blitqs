/**
 * Name, version and build number of this server (packaging/build-info.js).
 * Installed copy: build-info.json written by packaging/package.ps1. From the sources: worked out
 * from git when the server starts.
 */
const fs = require('fs');
const path = require('path');

let cached = null;

function buildInfo() {
    if (cached) return cached;
    try {
        cached = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'build-info.json'), 'utf8'));
    } catch {
        try {
            cached = require('../../packaging/build-info').get();
        } catch {
            cached = { name: 'BlitQS', version: '', build: 0, commit: '', date: null, label: 'BlitQS' };
        }
    }
    return cached;
}

/** CHANGELOG.md: next to the server folder (installed copy) or at the root of the sources. */
function changelogPath() {
    const file = path.join(__dirname, '..', '..', 'CHANGELOG.md');
    return fs.existsSync(file) ? file : null;
}

module.exports = { buildInfo, changelogPath };
