import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../../api';
import './AgentEdit.css';

export default function AgentEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isNew = id === 'new';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [services, setServices] = useState([]);
  const [counters, setCounters] = useState([]);
  const [expandedSvc, setExpandedSvc] = useState(new Set());
  const [expandedPri, setExpandedPri] = useState(new Set());
  const [serviceSearch, setServiceSearch] = useState('');
  const [prioritySearch, setPrioritySearch] = useState('');
  const roleOptions = [
    { value: 'admin', label: 'Admin', roleId: 1 },
    { value: 'agent', label: 'Agent', roleId: 2 }
  ];
  const [formData, setFormData] = useState({
    agentName: '',
    password: '',
    serviceCodeList: [],
    priorityServiceCodeList: [],
    screenID: 0,
    agentCounter: '',
    counterID: null,
    allowedCounters: null, // null = all counters, else a list of counter ids
    treatPriorityAsRegular: 'no',
    role: 'agent',
    roleId: 2
  });

  useEffect(() => { load(); }, [id]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [svcRes, counterRes] = await Promise.all([
        api.get('/services'),
        api.get('/agents/counters')
      ]);
      setServices(svcRes.data || []);
      setCounters(counterRes.data || []);
      if (!isNew) {
        const agRes = await api.get(`/agents/${id}`);
        const a = agRes.data || {};
        const agentRole = a.role || 'agent';
        const agentRoleId = a.roleId || (a.role === 'admin' ? 1 : 2);
        setFormData({
          agentName: a.agentName || '',
          password: '',
          serviceCodeList: Array.isArray(a.serviceCodeList) ? a.serviceCodeList : (typeof a.serviceCodeList === 'string' ? a.serviceCodeList.split(',').map(s=>s.trim()).filter(Boolean) : []),
          priorityServiceCodeList: Array.isArray(a.priorityServiceCodeList) ? a.priorityServiceCodeList : (typeof a.priorityServiceCodeList === 'string' ? a.priorityServiceCodeList.split(',').map(s=>s.trim()).filter(Boolean) : []),
          screenID: a.screenID ?? 0,
          agentCounter: a.agentCounter || '',
          counterID: a.counterID ?? null,
          allowedCounters: Array.isArray(a.allowedCounters) ? a.allowedCounters : null,
          treatPriorityAsRegular: a.treatPriorityAsRegular || 'no',
          role: agentRole,
          roleId: agentRoleId
        });
      }
    } catch (e) {
      console.error(e);
      setError('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const childrenMap = useMemo(() => {
    const map = new Map();
    services.forEach(s => map.set(s.serviceCode, []));
    services.forEach(s => { if (s.parent != null) { const arr = map.get(s.parent) || []; arr.push(s.serviceCode); map.set(s.parent, arr); }});
    return map;
  }, [services]);

  const buildTree = useMemo(() => {
    const byParent = new Map();
    services.forEach(s => { const p = s.parent == null ? null : s.parent; const arr = byParent.get(p) || []; arr.push(s); byParent.set(p, arr); });
    const makeNode = (svc) => ({ ...svc, children: (byParent.get(svc.serviceCode) || []).map(makeNode) });
    const roots = (byParent.get(null) || []).map(makeNode);
    return roots;
  }, [services]);

  const labelOf = (s) => (s.title_fr || s.title_mg || s.title_en || s.description || `Service #${s.serviceCode}`);

  const collectDescendants = (code, map) => {
    const out = [];
    const stack = [code];
    while (stack.length) { const c = stack.pop(); const kids = map.get(c) || []; kids.forEach(k => { out.push(k); stack.push(k); }); }
    return out;
  };

  const toggleCascading = (listKey, code, checked) => {
    setFormData(prev => {
      const current = new Set(prev[listKey]);
      const descendants = collectDescendants(code, childrenMap);
      if (checked) { current.add(code); descendants.forEach(d => current.add(d)); }
      else { current.delete(code); descendants.forEach(d => current.delete(d)); }
      return { ...prev, [listKey]: Array.from(current) };
    });
  };

  const toggleExpand = (setState, expandedSet, code) => {
    const next = new Set(expandedSet); next.has(code) ? next.delete(code) : next.add(code); setState(next);
  };

  const selectAll = (listKey) => { setFormData(prev => ({ ...prev, [listKey]: services.map(s => s.serviceCode) })); };
  const deselectAll = (listKey) => { setFormData(prev => ({ ...prev, [listKey]: [] })); };

  const filterBySearch = (items, q) => {
    const query = q.trim().toLowerCase(); if (!query) return items;
    return items.filter(s => ((labelOf(s) || '').toLowerCase().includes(query)) || String(s.serviceCode).includes(query));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.agentName.trim()) { setError('Agent name is required'); return; }
    if (isNew && !formData.password) { setError('Password is required for new agents'); return; }
    if (Array.isArray(formData.allowedCounters) && formData.allowedCounters.length === 0) {
      setError('Allowed counters: choose at least one counter, or "All counters"'); return;
    }

    try {
      setLoading(true); setError(null);
      const payload = {
        agentName: formData.agentName.trim(),
        serviceCodeList: Array.isArray(formData.serviceCodeList) ? formData.serviceCodeList : [],
        priorityServiceCodeList: Array.isArray(formData.priorityServiceCodeList) ? formData.priorityServiceCodeList : [],
        agentCounter: formData.agentCounter.trim() || 'none',
        counterID: formData.counterID ? Number(formData.counterID) : null,
        allowedCounters: formData.allowedCounters,
        treatPriorityAsRegular: formData.treatPriorityAsRegular || 'no',
        role: formData.role || 'agent',
        roleId: formData.roleId || 2
      };
      if (formData.password) payload.password = formData.password;

      if (isNew) { await api.post('/agents/register', payload); setSuccess('Agent created successfully'); }
      else { await api.put(`/agents/update/${id}`, payload); setSuccess('Agent updated successfully'); }
      setTimeout(() => navigate('/agents'), 1200);
    } catch (err) {
      console.error('Failed to save agent:', err);
      setError(err.response?.data?.error || 'Failed to save agent');
    } finally { setLoading(false); }
  };

  return (
    <div className="agent-edit-page">
      <div className="agent-edit-header">
        <h1>{isNew ? 'Add New Agent' : `Edit Agent #${id}`}</h1>
        <div><Link to="/agents">← Back to Agents</Link></div>
      </div>

      {loading && <div>Loading…</div>}
      {error && <div className="alert error-alert">{error}</div>}
      {success && <div className="alert success-alert">{success}</div>}

      {!loading && (
        <form onSubmit={handleSubmit}>
          <div className="agent-edit-grid">
            <div className="card">
              <div className="form-group">
                <label htmlFor="agentName">Agent Name *</label>
                <input id="agentName" name="agentName" type="text" value={formData.agentName} onChange={handleInputChange} required />
              </div>
              <div className="form-group">
                <label htmlFor="role">Role</label>
                <select 
                  id="role" 
                  name="role" 
                  value={formData.role} 
                  onChange={(e) => {
                    const selected = roleOptions.find(opt => opt.value === e.target.value);
                    setFormData(prev => ({ 
                      ...prev, 
                      role: e.target.value,
                      roleId: selected?.roleId || 2
                    }));
                  }}
                >
                  {roleOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="password">Password {isNew ? '*' : '(leave empty to keep current)'}</label>
                <input id="password" name="password" type="password" value={formData.password} onChange={handleInputChange} required={isNew} />
              </div>
              <div className="form-group">
                <label htmlFor="counterID">Counter</label>
                <select
                  id="counterID"
                  name="counterID"
                  value={formData.counterID ?? ''}
                  onChange={(e) => {
                    const selectedId = e.target.value ? Number(e.target.value) : null;
                    const selectedCounter = counters.find(c => c.id === selectedId);
                    setFormData(prev => ({
                      ...prev,
                      counterID: selectedId,
                      agentCounter: selectedCounter ? selectedCounter.name : ''
                    }));
                  }}
                >
                  <option value="">None: the agent chooses it in the Agent Caller</option>
                  {counters.filter(c => (c.isActive !== false || c.id === formData.counterID)
                    && (!Array.isArray(formData.allowedCounters) || formData.allowedCounters.includes(c.id))).map(c => (
                    <option key={c.id} value={c.id}>{c.name}{c.isActive === false ? ' (disabled)' : ''}</option>
                  ))}
                </select>
                <small>Agents can change their counter themselves, among the allowed counters. Calls are shown on the screens of the counter (Administration › Counters).</small>
              </div>
              <div className="form-group allowed-counters">
                <span className="allowed-counters-label">Allowed counters</span>
                <div className="allowed-counters-modes" role="radiogroup" aria-label="Allowed counters">
                  <label>
                    <input type="radio" name="allowedMode" checked={!Array.isArray(formData.allowedCounters)}
                      onChange={() => setFormData(prev => ({ ...prev, allowedCounters: null }))} />
                    All counters
                  </label>
                  <label>
                    <input type="radio" name="allowedMode" checked={Array.isArray(formData.allowedCounters)}
                      onChange={() => setFormData(prev => ({ ...prev, allowedCounters: prev.counterID ? [Number(prev.counterID)] : [] }))} />
                    Only some counters
                  </label>
                </div>
                {Array.isArray(formData.allowedCounters) && (
                  <div className="allowed-counters-list">
                    {counters.length === 0 && <small>No counter yet.</small>}
                    {counters.map(c => (
                      <label key={c.id} className={c.isActive === false ? 'is-disabled' : ''}>
                        <input
                          type="checkbox"
                          checked={formData.allowedCounters.includes(c.id)}
                          onChange={(e) => setFormData(prev => {
                            const list = e.target.checked
                              ? [...prev.allowedCounters, c.id]
                              : prev.allowedCounters.filter(x => x !== c.id);
                            // Leave the current counter if it is no longer allowed
                            const keep = !prev.counterID || list.includes(Number(prev.counterID));
                            return { ...prev, allowedCounters: list, counterID: keep ? prev.counterID : null, agentCounter: keep ? prev.agentCounter : '' };
                          })}
                        />
                        {c.name}{c.screenID ? <span className="allowed-counters-screen">screen {c.screenID}</span> : null}{c.isActive === false ? ' (disabled)' : ''}
                      </label>
                    ))}
                  </div>
                )}
                <small>
                  {!Array.isArray(formData.allowedCounters)
                    ? 'The agent can sit at any counter.'
                    : formData.allowedCounters.length === 1
                      ? 'Only one counter: the agent is placed there automatically at sign-in.'
                      : `The agent chooses among these ${formData.allowedCounters.length} counters at sign-in.`}
                </small>
              </div>
              <div className="form-group">
                <label htmlFor="treatPriorityAsRegular">
                  <input 
                    id="treatPriorityAsRegular" 
                    name="treatPriorityAsRegular" 
                    type="checkbox" 
                    checked={formData.treatPriorityAsRegular === 'yes'} 
                    onChange={(e) => setFormData(prev => ({ ...prev, treatPriorityAsRegular: e.target.checked ? 'yes' : 'no' }))}
                    style={{ marginRight: '8px' }}
                  />
                  Treat priority tickets as regular
                </label>
                <small style={{ display: 'block', marginTop: '4px', color: '#666' }}>
                  When checked, priority tickets will be mixed with regular tickets (no priority handling)
                </small>
              </div>
              <div className="actions">
                <button type="button" className="cancel-btn" onClick={() => navigate('/agents')}>Cancel</button>
                <button type="submit" className="submit-btn">{isNew ? 'Create Agent' : 'Update Agent'}</button>
              </div>
            </div>

            <div className="card">
              <div className="form-group">
                <label>Assignable Services</label>
                <div className="inline-actions">
                  <button type="button" className="cancel-btn" onClick={()=>deselectAll('serviceCodeList')}>Deselect All</button>
                  <button type="button" className="submit-btn" onClick={()=>selectAll('serviceCodeList')}>Select All</button>
                </div>
                <input type="text" placeholder="Search services..." value={serviceSearch} onChange={(e)=>setServiceSearch(e.target.value)} />
                <div className="tree-box">
                  {buildTree
                    .filter(root => filterBySearch([root], serviceSearch).length || filterBySearch(root.children || [], serviceSearch).length || !serviceSearch)
                    .map(root => (
                      <TreeNode
                        key={`svc-${root.serviceCode}`}
                        node={root}
                        labelOf={labelOf}
                        selected={new Set(formData.serviceCodeList)}
                        onToggle={(code, checked)=>toggleCascading('serviceCodeList', code, checked)}
                        expandedSet={expandedSvc}
                        onExpand={(code)=>toggleExpand(setExpandedSvc, expandedSvc, code)}
                        filter={serviceSearch}
                      />
                    ))}
                </div>
                <small>Selecting a parent assigns all its children.</small>
              </div>

              <div className="form-group">
                <label>Priority Services</label>
                <div className="inline-actions">
                  <button type="button" className="cancel-btn" onClick={()=>deselectAll('priorityServiceCodeList')}>Deselect All</button>
                  <button type="button" className="submit-btn" onClick={()=>selectAll('priorityServiceCodeList')}>Select All</button>
                </div>
                <input type="text" placeholder="Search priority services..." value={prioritySearch} onChange={(e)=>setPrioritySearch(e.target.value)} />
                <div className="tree-box">
                  {buildTree
                    .filter(root => filterBySearch([root], prioritySearch).length || filterBySearch(root.children || [], prioritySearch).length || !prioritySearch)
                    .map(root => (
                      <TreeNode
                        key={`pri-${root.serviceCode}`}
                        node={root}
                        labelOf={labelOf}
                        selected={new Set(formData.priorityServiceCodeList)}
                        onToggle={(code, checked)=>toggleCascading('priorityServiceCodeList', code, checked)}
                        expandedSet={expandedPri}
                        onExpand={(code)=>toggleExpand(setExpandedPri, expandedPri, code)}
                        filter={prioritySearch}
                      />
                    ))}
                </div>
                <small>Selecting a parent assigns all its children.</small>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

function TreeNode({ node, labelOf, selected, onToggle, expandedSet, onExpand, filter }) {
  const hasChildren = (node.children || []).length > 0;
  const isExpanded = expandedSet.has(node.serviceCode);
  const label = labelOf(node);
  const match = (txt) => (txt||'').toLowerCase().includes((filter||'').toLowerCase());
  const visible = !filter || match(label) || (node.children||[]).some(ch => match(labelOf(ch)));
  if (!visible) return null;
  const checked = selected.has(node.serviceCode);
  return (
    <div style={{ marginLeft: 12, padding: '2px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {hasChildren ? (
          <button type="button" className="expand-btn" onClick={()=>onExpand(node.serviceCode)} style={{ padding: 0, width: 16, height: 16, lineHeight: '16px' }}>
            {isExpanded ? '▼' : '▶'}
          </button>
        ) : (
          <span className="expand-spacer" style={{ width: 16 }}></span>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={checked} onChange={(e)=>onToggle(node.serviceCode, e.target.checked)} style={{ margin: 0 }} />
          <span>{label} (#{node.serviceCode})</span>
        </label>
      </div>
      {isExpanded && hasChildren && (
        <div style={{ marginLeft: 14 }}>
          {node.children.map(ch => (
            <TreeNode
              key={ch.serviceCode}
              node={ch}
              labelOf={labelOf}
              selected={selected}
              onToggle={onToggle}
              expandedSet={expandedSet}
              onExpand={onExpand}
              filter={filter}
            />
          ))}
        </div>
      )}
    </div>
  );
}
