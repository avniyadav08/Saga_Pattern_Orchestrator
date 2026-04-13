import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { ShoppingCart, CreditCard, Package, RefreshCw, AlertTriangle, CheckCircle, XCircle } from 'lucide-react';
import './index.css';

const ORCHESTRATOR_URL = import.meta.env.VITE_ORCHESTRATOR_URL || 'http://localhost:3000';

function App() {
  const [sagas, setSagas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [simulateFailureOn, setSimulateFailureOn] = useState('NONE');

  const fetchSagas = async () => {
    try {
      const res = await axios.get(`${ORCHESTRATOR_URL}/sagas`);
      setSagas(res.data);
    } catch (err) {
      console.error('Failed to fetch sagas:', err);
    }
  };

  useEffect(() => {
    fetchSagas();
    const interval = setInterval(fetchSagas, 2000); // Poll every 2 seconds
    return () => clearInterval(interval);
  }, []);

  const handleStartTransaction = async () => {
    setLoading(true);
    try {
      await axios.post(`${ORCHESTRATOR_URL}/start-saga`, {
        product: 'Premium Keyboard',
        amount: 149.99,
        simulateFailureOn: simulateFailureOn === 'NONE' ? null : simulateFailureOn
      });
      fetchSagas();
    } catch (err) {
      console.error('Failed to start transaction:', err);
    } finally {
      setLoading(false);
    }
  };

  const getStepStatus = (saga, stepName) => {
    // Determine overall step visual state from logs
    const stepLogs = saga.logs.filter(l => l.step === stepName);
    if (stepLogs.some(l => l.status === 'SUCCESS')) return 'success';
    if (stepLogs.some(l => l.status === 'FAILED')) return 'error';
    if (saga.status === 'ROLLED_BACK' || saga.status === 'FAILED_ROLLBACK') {
      const rollbackLog = saga.logs.find(l => l.step === `ROLLBACK_${stepName}`);
      if (rollbackLog) return 'rollback';
    }
    if (stepLogs.some(l => l.status === 'PENDING' || l.status === 'RETRYING')) return 'active';
    return 'inactive';
  };

  const renderIcon = (status, DefaultIcon) => {
    if (status === 'success') return <CheckCircle size={20} className="text-emerald-400" />;
    if (status === 'error') return <XCircle size={20} className="text-red-400" />;
    if (status === 'rollback') return <RefreshCw size={20} className="text-purple-400" />;
    if (status === 'active') return <DefaultIcon size={20} className="text-amber-400 animate-pulse" />;
    return <DefaultIcon size={20} className="text-slate-400" />;
  };

  return (
    <div className="dashboard-container">
      <header>
        <h1>Saga Orchestrator</h1>
        <p className="subtitle">Distributed Transactions Demo (Order &rarr; Payment &rarr; Inventory)</p>
      </header>

      <div className="glass-card controls-section">
        <div className="control-group">
          <label htmlFor="failure-selector">Simulate Failure Strategy</label>
          <select 
            id="failure-selector" 
            value={simulateFailureOn} 
            onChange={(e) => setSimulateFailureOn(e.target.value)}
          >
            <option value="NONE">No Forced Failures (Happy Path)</option>
            <option value="PAYMENT">Force Payment Failure (Rollback Order)</option>
            <option value="INVENTORY">Force Inventory Failure (Rollback Payment & Order)</option>
          </select>
        </div>
        <button 
          className="btn btn-primary" 
          onClick={handleStartTransaction} 
          disabled={loading}
        >
          {loading ? 'Starting...' : 'Start Transaction'}
        </button>
      </div>

      <div className="sagas-grid">
        {sagas.length === 0 ? (
          <div className="glass-card empty-state">
            <Package size={48} style={{ opacity: 0.5, margin: '0 auto 1rem' }} />
            <p>No transactions yet. Start one above!</p>
          </div>
        ) : (
          sagas.map((saga) => (
            <div key={saga._id} className="glass-card saga-card">
              <div className="saga-header">
                <div>
                  <div className="saga-id">ID: {saga._id.slice(-6).toUpperCase()}</div>
                  <div style={{ fontSize: '0.9rem', marginTop: '4px' }}>
                    {saga.product} - ${saga.amount}
                  </div>
                </div>
                <span className={`status-badge status-${saga.status}`}>
                  {saga.status}
                </span>
              </div>

              <div className="process-steps">
                {/* Step 1: Order */}
                <div className={`step ${getStepStatus(saga, 'ORDER')}`}>
                  {renderIcon(getStepStatus(saga, 'ORDER'), ShoppingCart)}
                </div>
                {/* Step 2: Payment */}
                <div className={`step ${getStepStatus(saga, 'PAYMENT')}`}>
                  {renderIcon(getStepStatus(saga, 'PAYMENT'), CreditCard)}
                </div>
                {/* Step 3: Inventory */}
                <div className={`step ${getStepStatus(saga, 'INVENTORY')}`}>
                  {renderIcon(getStepStatus(saga, 'INVENTORY'), Package)}
                </div>
              </div>

              <div className="logs-container">
                {saga.logs.map((log, index) => (
                  <div key={index} className="log-entry">
                    <span className="log-time">
                      {new Date(log.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                    <span className={`log-msg ${log.status}`}>
                      [{log.step}] {log.message}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default App;
