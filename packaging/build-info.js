#!/usr/bin/env node
/**
 * Name, version and build number of BlitQS, the same for every program of one build.
 *
 *   name     "BlitQS"
 *   version  packaging/VERSION (raise it for a release)
 *   build    number of commits in the git history (git rev-list --count HEAD): it only goes up,
 *            and the same code always gets the same number
 *   commit   short commit id, "+" added when the working copy has uncommitted changes
 *   date     when this information was made (= build time)
 *
 * Without git (copy of the sources without .git): BLITQS_BUILD / BLITQS_COMMIT, else build 0.
 *
 *   node packaging/build-info.js <file.json> [...]   writes the JSON to each file (web apps, server)
 *   node packaging/build-info.js                     prints it
 *   require('../packaging/build-info').get()          from Node
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function git(...args) {
    try {
        return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        return '';
    }
}

function get() {
    const version = fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').split(/\r?\n/)[0].trim();
    const count = git('rev-list', '--count', 'HEAD');
    const build = Number(process.env.BLITQS_BUILD || count || 0);
    let commit = process.env.BLITQS_COMMIT || git('rev-parse', '--short', 'HEAD');
    if (commit && !process.env.BLITQS_COMMIT && git('status', '--porcelain', '--untracked-files=no')) commit += '+';
    return {
        name: 'BlitQS',
        version,
        build,
        commit,
        date: new Date().toISOString(),
        label: `BlitQS ${version} · build ${build}`,
    };
}

module.exports = { get };

if (require.main === module) {
    const info = get();
    const files = process.argv.slice(2);
    if (!files.length) {
        console.log(JSON.stringify(info, null, 2));
    } else {
        for (const f of files) {
            fs.mkdirSync(path.dirname(path.resolve(f)), { recursive: true });
            fs.writeFileSync(f, `${JSON.stringify(info, null, 2)}\n`);
        }
        console.log(`${info.label} (${info.commit || 'no commit'}) -> ${files.join(', ')}`);
    }
}
