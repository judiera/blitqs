import React, { useEffect, useState } from 'react';
import api from '../../api';
import appBuild from '../../appBuild';
import { useModules } from '../../modules';
import './About.css';

// Inline markdown: `code` and **bold** only (the changelog uses nothing else)
function inline(text, keyBase) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map((p, i) => {
    const key = `${keyBase}-${i}`;
    if (p.startsWith('`')) return <code key={key}>{p.slice(1, -1)}</code>;
    if (p.startsWith('**')) return <strong key={key}>{p.slice(2, -2)}</strong>;
    return <React.Fragment key={key}>{p}</React.Fragment>;
  });
}

/** Small markdown renderer for CHANGELOG.md: headings, bullet lists (2 levels), paragraphs. */
export function Markdown({ text }) {
  const blocks = [];
  let list = null;
  let para = null;
  const flush = () => {
    if (list) { blocks.push(list); list = null; }
    if (para) { blocks.push(para); para = null; }
  };
  text.split(/\r?\n/).forEach((line, n) => {
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
    if (heading) {
      flush();
      const Tag = `h${Math.min(heading[1].length + 1, 5)}`;
      blocks.push(<Tag key={n}>{inline(heading[2], n)}</Tag>);
    } else if (bullet) {
      if (para) flush();
      if (!list) list = { type: 'list', items: [], key: n };
      const item = { text: bullet[2], key: n, children: [] };
      const parent = list.items[list.items.length - 1];
      if (bullet[1].length >= 2 && parent) parent.children.push(item);
      else list.items.push(item);
    } else if (line.trim() === '') {
      flush();
    } else if (list && /^\s+/.test(line)) {
      const last = list.items[list.items.length - 1];
      const target = last.children.length ? last.children[last.children.length - 1] : last;
      target.text += ` ${line.trim()}`;
    } else if (para) {
      para.text += ` ${line.trim()}`;
    } else {
      flush();
      para = { type: 'p', text: line.trim(), key: n };
    }
  });
  flush();
  return (
    <div className="md">
      {blocks.map(b => (b.type === 'p' ? <p key={b.key}>{inline(b.text, b.key)}</p> : b.type === 'list' ? (
        <ul key={b.key}>
          {b.items.map(it => (
            <li key={it.key}>
              {inline(it.text, it.key)}
              {it.children.length > 0 && (
                <ul>{it.children.map(c => <li key={c.key}>{inline(c.text, c.key)}</li>)}</ul>
              )}
            </li>
          ))}
        </ul>
      ) : b))}
    </div>
  );
}

/**
 * About BlitQS: name, version and build number of this admin app and of the server,
 * and the changelog (GET /version/changelog, the CHANGELOG.md of the installation).
 */
export default function About() {
  const [server, setServer] = useState(null);
  const modules = useModules();
  const [serverError, setServerError] = useState('');
  const [changelog, setChangelog] = useState(null);
  const [changelogError, setChangelogError] = useState('');

  useEffect(() => {
    let alive = true;
    api.get('/version')
      .then(res => { if (alive) setServer(res.data); })
      .catch(() => { if (alive) setServerError('The server did not answer.'); });
    api.get('/version/changelog', { responseType: 'text', transformResponse: r => r })
      .then(res => { if (alive) setChangelog(String(res.data || '')); })
      .catch(() => { if (alive) setChangelogError('No changelog in this installation.'); });
    return () => { alive = false; };
  }, []);

  const differs = server && (String(server.build) !== String(appBuild.build) || server.version !== appBuild.version);

  return (
    <div className="page about-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">About {appBuild.name}</h1>
          <p className="page-subtitle">Version, build number and changes.</p>
        </div>
      </div>

      <div className="about-builds">
        <div className="about-build">
          <div className="about-build-what">Admin interface</div>
          <div className="about-build-version">{appBuild.version}</div>
          <div className="about-build-number">build {appBuild.build}</div>
          {appBuild.commit && <div className="about-build-meta">commit {appBuild.commit}</div>}
        </div>
        <div className="about-build">
          <div className="about-build-what">Server</div>
          {server ? (
            <>
              <div className="about-build-version">{server.version}</div>
              <div className="about-build-number">build {server.build}</div>
              {server.commit && <div className="about-build-meta">commit {server.commit}</div>}
            </>
          ) : <div className="about-build-meta">{serverError || 'Loading…'}</div>}
        </div>
        <div className="about-build">
          <div className="about-build-what">Edition</div>
          <div className="about-build-version">{modules.edition === 'pro' && modules.licence?.status === 'valid' ? 'Pro' : 'Community'}</div>
          <div className="about-build-meta">
            {modules.edition === 'pro' && modules.licence?.status === 'valid'
              ? `Licensed to ${modules.licence.customer} · ${modules.licence.site}${modules.licence.expires ? ` · until ${modules.licence.expires}` : ''}`
              : modules.edition === 'pro' ? (modules.licence?.message || 'No licence') : 'GNU AGPL-3.0'}
          </div>
        </div>
      </div>

      {differs && (
        <div className="alert alert-warning">
          This admin interface (build {appBuild.build}) and the server (build {server.build}) come from
          different builds. Reload the page; if it stays, update the program on this computer or on the server.
        </div>
      )}

      <section className="about-changelog">
        <h2 className="about-section-title">Changelog</h2>
        {changelog === null && !changelogError && <div className="about-muted">Loading…</div>}
        {changelogError && <div className="about-muted">{changelogError}</div>}
        {changelog && <Markdown text={changelog.replace(/^# .*\r?\n/, '')} />}
      </section>
    </div>
  );
}
