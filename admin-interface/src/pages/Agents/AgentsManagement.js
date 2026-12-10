import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import BulkTools from '../../components/BulkTools';
import './AgentsManagement.css';

// CSV import / export (backend: routes/agents.js planImport). Lists inside a cell use commas.
const CSV_COLUMNS = [
  { name: 'name', help: 'Sign-in name. An existing name updates that agent (case is ignored).' },
  { name: 'password', help: 'Required for a new agent (4 characters min). Empty = unchanged for an existing agent. Exports leave it empty.' },
  { name: 'role', help: 'agent or admin (empty = agent).' },
  { name: 'services', help: 'Service codes the agent calls, separated by commas (e.g. 2, 3, 4). Codes are in Services and in its export.' },
  { name: 'priority_services', help: 'Service codes the agent calls first, separated by commas.' },
  { name: 'allowed_counters', help: 'Counter names separated by commas (e.g. Caisse 1, Caisse 2). Empty or "all" = every counter.' },
];
const CSV_TEMPLATE = [
  ['Hery', 'ChangeMe1', 'agent', '2, 3', '4', 'Caisse 1, Caisse 2'],
  ['Rasoa', 'ChangeMe2', 'agent', '5', '', 'all'],
  ['Superviseur', 'ChangeMe3', 'admin', '', '', ''],
];
const exportAgents = async () => {
  const [agentsRes, countersRes] = await Promise.all([api.get('/agents'), api.get('/counters').catch(() => ({ data: [] }))]);
  const counterName = Object.fromEntries((countersRes.data || []).map(c => [c.id, c.name]));
  return (agentsRes.data || [])
    .sort((a, b) => String(a.agentName).localeCompare(String(b.agentName), undefined, { sensitivity: 'base', numeric: true }))
    .map(a => [
      a.agentName,
      '',
      a.role === 'admin' ? 'admin' : 'agent',
      (a.serviceCodeList || []).join(', '),
      (a.priorityServiceCodeList || []).join(', '),
      Array.isArray(a.allowedCounters) ? a.allowedCounters.map(id => counterName[id] || id).join(', ') : 'all',
    ]);
};

const AgentsManagement = () => {
  const [agents, setAgents] = useState([]);
  const [filteredAgents, setFilteredAgents] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingAgent, setEditingAgent] = useState(null);
  const [formData, setFormData] = useState({
    agentName: '',
    password: '',
    serviceCodeList: [],
    priorityServiceCodeList: [],
    screenID: '',
    agentCounter: ''
  });
  const [serviceSearch, setServiceSearch] = useState('');
  const [prioritySearch, setPrioritySearch] = useState('');
  const [expandedSvc, setExpandedSvc] = useState(new Set());
  const [expandedPri, setExpandedPri] = useState(new Set());
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    filterAgents();
  }, [agents, searchQuery]);

  const [counterNames, setCounterNames] = useState({});
  const allowedLabel = (agent) => (Array.isArray(agent.allowedCounters)
    ? agent.allowedCounters.map(id => counterNames[id]).filter(Boolean).join(', ') || 'None'
    : 'All');

  const loadData = async () => {
    try {
      setLoading(true);
      const [agentsRes, servicesRes, countersRes] = await Promise.all([
        api.get('/agents'),
        api.get('/services'),
        api.get('/counters').catch(() => ({ data: [] }))
      ]);
      setAgents(agentsRes.data || []);
      setCounterNames(Object.fromEntries((countersRes.data || []).map(c => [c.id, c.name])));
      setServices(servicesRes.data || []);
      setError(null);
    } catch (err) {
      console.error('Failed to load data:', err);
      setError('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const filterAgents = () => {
    if (!searchQuery.trim()) {
      setFilteredAgents(agents);
      return;
    }

    const query = searchQuery.toLowerCase();
    const filtered = agents.filter(a =>
      a.agentName?.toLowerCase().includes(query) ||
      a.agentCounter?.toString().includes(query) ||
      a.screenID?.toString().includes(query)
    );
    setFilteredAgents(filtered);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const openAddModal = () => {
    navigate('/agents/new');
  };
  // Removed modal rendering block

  const openEditModal = (agent) => {
    navigate(`/agents/${agent.agentID}`);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingAgent(null);
    setFormData({
      agentName: '',
      password: '',
      serviceCodeList: [],
      priorityServiceCodeList: [],
      screenID: 0,
      agentCounter: ''
    });
    setError(null);
    setSuccess(null);
  };

  const filterBySearch = (items, q) => {
    const query = q.trim().toLowerCase();
    if (!query) return items;
    return items.filter(s => (
      (s.titleFR || s.titleMG || s.titleEN || s.description || '').toLowerCase().includes(query)
      || String(s.serviceCode).includes(query)
    ));
  };
  const childrenMap = React.useMemo(() => {
    const map = new Map();
    services.forEach(s => map.set(s.serviceCode, []));
    services.forEach(s => {
      if (s.parent != null) {
        const arr = map.get(s.parent) || [];
        arr.push(s.serviceCode);
        map.set(s.parent, arr);
      }
    });
    return map;
  }, [services]);

  const buildTree = React.useMemo(() => {
    const byParent = new Map();
    services.forEach(s => {
      const p = s.parent == null ? null : s.parent;
      const arr = byParent.get(p) || [];
      arr.push(s);
      byParent.set(p, arr);
    });
    const makeNode = (svc) => ({
      ...svc,
      children: (byParent.get(svc.serviceCode) || []).map(makeNode)
    });
    const roots = (byParent.get(null) || []).map(makeNode);
    return roots;
  }, [services]);

  const labelOf = (s) => (s.title_fr || s.title_mg || s.title_en || s.description || `Service #${s.serviceCode}`);

  const collectDescendants = (code, map) => {
    const out = [];
    const stack = [code];
    while (stack.length) {
      const c = stack.pop();
      const kids = map.get(c) || [];
      kids.forEach(k => { out.push(k); stack.push(k); });
    }
    return out;
  };

  const toggleCascading = (listKey, code, checked) => {
    setFormData(prev => {
      const current = new Set(prev[listKey]);
      const descendants = collectDescendants(code, childrenMap);
      if (checked) {
        current.add(code);
        descendants.forEach(d => current.add(d));
      } else {
        current.delete(code);
        descendants.forEach(d => current.delete(d));
      }
      return { ...prev, [listKey]: Array.from(current) };
    });
  };
  const getServiceNames = (list) => {
    const arr = Array.isArray(list) ? list : (typeof list === 'string' ? list.split(',').map(s => s.trim()).filter(Boolean) : []);
    const names = arr.map(code => {
      const svc = services.find(s => s.serviceCode === Number(code));
      return svc ? labelOf(svc) : `#${code}`;
    });
    return names.join(', ');
  };

  const roleLabel = (agent) => {
    if (agent?.role) return agent.role;
    if (agent?.roleId === 1) return 'admin';
    if (agent?.roleId === 2) return 'agent';
    return 'agent';
  };

  const handleDelete = async (agentID) => {
    if (!window.confirm('Delete this agent?')) return;
    try {
      await api.delete(`/agents/${agentID}`);
      await loadData();
      setSuccess('Agent deleted');
    } catch (e) {
      setError('Failed to delete agent');
    }
  };

  return (
    <div className="page agents-management">
      <div className="page-header">
        <div>
          <h1 className="page-title">Agents Management</h1>
          <p className="page-subtitle">Configure agent accounts and their service permissions</p>
        </div>
        <div className="page-actions">
          <div className="search-wrapper" style={{ position: 'relative' }}>
            <input
              type="text"
              placeholder="Search agents..."
              className="form-input"
              style={{ width: '250px', paddingRight: '35px' }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
          </div>
          <BulkTools
            noun="agents"
            item="Agent"
            endpoint="/agents/import"
            filePrefix="agents"
            columns={CSV_COLUMNS}
            templateRows={CSV_TEMPLATE}
            exportRows={exportAgents}
            notes={['Agents missing from the file are not changed or deleted.', 'You cannot remove your own admin role.']}
            onImported={loadData}
          />
          <button onClick={openAddModal} className="btn btn-primary">+ Create Agent</button>
        </div>
      </div>

      <div className="agents-list">
        {filteredAgents.length === 0 ? (
          <div className="empty">No agents found</div>
        ) : (
          filteredAgents.map(agent => (
            <div key={agent.agentID} className="agent-card">
              <div className="agent-header">
                <h3>{agent.agentName}</h3>
                <span className="agent-id">ID: {agent.agentID}</span>
              </div>
              <div className="agent-details">
                <div className="detail-item">
                  <span className="label">Role:</span>
                  <span className="value">{roleLabel(agent)}</span>
                </div>
                <div className="detail-item">
                  <span className="label">Counter:</span>
                  <span className="value">{agent.agentCounter || '-'}</span>
                </div>
                <div className="detail-item">
                  <span className="label">Allowed counters:</span>
                  <span className="value small">{allowedLabel(agent)}</span>
                </div>
                <div className="detail-item">
                  <span className="label">Services:</span>
                  <span className="value small">{getServiceNames(agent.serviceCodeList)}</span>
                </div>
                <div className="detail-item">
                  <span className="label">Priority Services:</span>
                  <span className="value small">{getServiceNames(agent.priorityServiceCodeList)}</span>
                </div>
              </div>
              <div className="agent-actions">
                <button
                  onClick={() => openEditModal(agent)}
                  className="edit-btn"
                >
                  ✏️ Edit
                </button>
                <button
                  onClick={() => handleDelete(agent.agentID)}
                  className="delete-btn"
                >
                  🗑️ Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default AgentsManagement;

// Local tree node renderer
function TreeNode({ node, labelOf, selected, onToggle, expandedSet, onExpand, filter }) {
  const hasChildren = (node.children || []).length > 0;
  const isExpanded = expandedSet.has(node.serviceCode);
  const label = labelOf(node);
  const match = (txt) => (txt || '').toLowerCase().includes((filter || '').toLowerCase());
  const visible = !filter || match(label) || (node.children || []).some(ch => match(labelOf(ch)));
  if (!visible) return null;
  const checked = selected.has(node.serviceCode);
  return (
    <div style={{ marginLeft: 12, padding: '2px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {hasChildren ? (
          <button type="button" className="expand-btn" onClick={() => onExpand(node.serviceCode)} style={{ padding: 0, width: 16, height: 16, lineHeight: '16px' }}>
            {isExpanded ? '▼' : '▶'}
          </button>
        ) : (
          <span className="expand-spacer" style={{ width: 16 }}></span>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={checked} onChange={(e) => onToggle(node.serviceCode, e.target.checked)} style={{ margin: 0 }} />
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
