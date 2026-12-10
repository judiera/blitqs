import React, { useState, useEffect } from 'react';
import api from '../../api';
import './AgentMessaging.css';

const AgentMessaging = () => {
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    // Load cached messages from localStorage
    const cached = localStorage.getItem('agentMessages');
    if (cached) {
      try {
        setMessages(JSON.parse(cached));
      } catch (e) {
        console.error('Failed to parse cached messages:', e);
      }
    }
    
    loadMessages();
    const interval = setInterval(loadMessages, 3000); // Poll every 3s
    return () => clearInterval(interval);
  }, []);

  const loadMessages = async () => {
    try {
      const res = await api.get('/messages/inbox');
      const newMessages = res.data?.messages || [];
      setMessages(newMessages);
      // Cache in localStorage
      localStorage.setItem('agentMessages', JSON.stringify(newMessages));
    } catch (err) {
      console.error('Failed to load messages:', err);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!messageText.trim()) {
      setError('Please enter a message');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      await api.post('/messages/broadcast', {
        message: messageText
      });
      setSuccess('Message broadcasted to all agents!');
      setMessageText('');
      setTimeout(() => setSuccess(null), 2000);
    } catch (err) {
      console.error('Failed to broadcast message:', err);
      setError(err.response?.data?.error || 'Failed to broadcast message');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (messageId) => {
    try {
      await api.delete(`/messages/${messageId}`);
      const updated = messages.filter(m => m.id !== messageId);
      setMessages(updated);
      localStorage.setItem('agentMessages', JSON.stringify(updated));
    } catch (err) {
      console.error('Failed to delete message:', err);
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('Clear all messages?')) return;
    try {
      await api.delete('/messages');
      setMessages([]);
      localStorage.removeItem('agentMessages');
    } catch (err) {
      console.error('Failed to clear messages:', err);
    }
  };

  return (
    <div className="agent-messaging">
      <h1>Agent Broadcast</h1>
      <p className="subtitle">Send broadcast messages to all agents (visible to everyone)</p>

      <div className="messaging-grid">
        <div className="card send-card">
          <h2>Broadcast Message</h2>
          <p style={{ fontSize: '0.9rem', color: '#666', marginBottom: '1rem' }}>
            📢 Your message will be sent to all agents
          </p>
          {error && <div className="alert error-alert">{error}</div>}
          {success && <div className="alert success-alert">{success}</div>}
          
          <form onSubmit={handleSend}>
            <div className="form-group">
              <label>Message:</label>
              <textarea
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Type your broadcast message..."
                rows="6"
                required
              />
            </div>

            <button type="submit" disabled={loading}>
              {loading ? '📡 Broadcasting...' : '📡 Broadcast to All'}
            </button>
          </form>
        </div>

        <div className="card inbox-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2>Inbox ({messages.length})</h2>
            {messages.length > 0 && (
              <button className="clear-btn" onClick={handleClearAll}>
                Clear All
              </button>
            )}
          </div>

          <div className="messages-list">
            {messages.length === 0 ? (
              <div className="no-messages">No messages</div>
            ) : (
              messages.map(msg => (
                <div key={msg.id} className="message-item">
                  <div className="message-header">
                    <strong>{msg.fromAgentName}</strong>
                    <span className="message-time">
                      {new Date(msg.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="message-body">{msg.message}</div>
                  <button 
                    className="delete-btn" 
                    onClick={() => handleDelete(msg.id)}
                    title="Delete"
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AgentMessaging;
