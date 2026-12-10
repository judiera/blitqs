import React, { useEffect, useState } from 'react';
import api from '../../api';
import './CounterForecast.css';
import { ticketLabel } from '../../utils/ticketLabel';

const CounterForecast = () => {
  const [counters, setCounters] = useState([]);
  const [servicesMap, setServicesMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setRefreshing(true);
      setError(null);

      const [forecastRes, servicesRes] = await Promise.all([
        api.get('/tickets/counterForecast'),
        api.get('/services')
      ]);

      const serviceMap = {};
      (servicesRes.data || []).forEach(svc => {
        serviceMap[svc.serviceCode] = svc.title_en || svc.description_en || svc.description || `Service ${svc.serviceCode}`;
      });

      setServicesMap(serviceMap);
      setCounters(forecastRes.data?.counters || []);
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Failed to load counter forecast');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const formatTicket = (ticket) => {
    if (!ticket) return '—';
    const serviceName = servicesMap[ticket.serviceID] || `Service ${ticket.serviceID}`;
    const numberLabel = ticket.number ? `#${ticketLabel(ticket)}` : `ID ${ticket.id}`;
    return `${numberLabel} • ${serviceName}`;
  };

  if (loading) {
    return <div className="counter-forecast-loading">loading data</div>;
  }

  return (
    <div className="counter-forecast-page">
      <div className="counter-forecast-header">
        <div>
          <h1>Counter Forecast</h1>
          <p className="subtitle">See what each counter is serving now and what is likely next.</p>
        </div>
        <button
          className="refresh-button"
          onClick={loadData}
          disabled={refreshing}
          title="Refresh counter forecast"
        >
          {refreshing ? '🔄 Refreshing...' : '🔄 Refresh'}
        </button>
      </div>

      {error && <div className="forecast-error">{error}</div>}

      <div className="counter-grid">
        {counters.map(counter => (
          <div className="counter-card" key={counter.agentID}>
            <div className="counter-card-header">
              <div>
                <div className="counter-name">{counter.counterName || 'Unassigned'}</div>
                <div className="agent-name">Agent: {counter.agentName}</div>
              </div>
              <div className="screen-id">Screen: {counter.screenID ?? '—'}</div>
            </div>

            <div className="ticket-row">
              <div className="ticket-label">Current ticket</div>
              <div className="ticket-value current">{formatTicket(counter.currentTicket)}</div>
            </div>

            <div className="ticket-row">
              <div className="ticket-label">Next probable</div>
              <div className="ticket-value next">{formatTicket(counter.nextTicket)}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default CounterForecast;
