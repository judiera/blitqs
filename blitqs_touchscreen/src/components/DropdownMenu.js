import React, { useState, useRef, useEffect } from 'react';
import appBuild from '../appBuild';
import './DropdownMenu.css';

function DropdownMenu({ lastUpdated, onRefresh, onOpenSettings, onOpenAppearance, onOpenAbout, loading }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const dropdownRef = useRef(null);

  const formatLastUpdated = () => {
    if (!lastUpdated) return 'Never';
    const now = new Date();
    const diff = Math.floor((now - lastUpdated) / 1000); // seconds
    
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return lastUpdated.toLocaleDateString();
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await onRefresh();
    setTimeout(() => setIsRefreshing(false), 600);
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  return (
    <div className="ts-dropdown-menu" ref={dropdownRef}>
      <button 
        className="ts-dropdown-toggle"
        onClick={() => setIsOpen(!isOpen)}
        title="Menu"
      >
        ⋮
      </button>

      {isOpen && (
        <div className="ts-dropdown-content">
          <div className="ts-dropdown-section">
            <div className="ts-dropdown-item-info">
              <span className="ts-dropdown-label">📊 Last Menu Refresh</span>
              <span className="ts-dropdown-value" title={lastUpdated ? lastUpdated.toLocaleString() : 'Never'}>
                {formatLastUpdated()}
              </span>
            </div>
          </div>

          <div className="ts-dropdown-divider"></div>

          <button 
            className={`ts-dropdown-item ${isRefreshing ? 'refreshing' : ''} ${loading ? 'disabled' : ''}`}
            onClick={() => {
              handleRefresh();
              setIsOpen(false);
            }}
            disabled={loading}
            title="Refresh menu"
          >
            <span className="ts-dropdown-item-icon">🔄</span>
            <span className="ts-dropdown-item-text">Refresh Menu</span>
          </button>

          <button 
            className="ts-dropdown-item"
            onClick={() => {
              onOpenSettings();
              setIsOpen(false);
            }}
            title="Settings"
          >
            <span className="ts-dropdown-item-icon">⚙️</span>
            <span className="ts-dropdown-item-text">Settings</span>
          </button>

          {onOpenAppearance && (
            <button
              className="ts-dropdown-item"
              onClick={() => {
                onOpenAppearance();
                setIsOpen(false);
              }}
              title="Appearance"
            >
              <span className="ts-dropdown-item-icon">🎨</span>
              <span className="ts-dropdown-item-text">Appearance</span>
            </button>
          )}

          <button 
            className="ts-dropdown-item"
            onClick={() => {
              onOpenAbout();
              setIsOpen(false);
            }}
            title="About"
          >
            <span className="ts-dropdown-item-icon">ℹ️</span>
            <span className="ts-dropdown-item-text">About</span>
          </button>
          <div className="ts-dropdown-version">{appBuild.label}</div>
        </div>
      )}
    </div>
  );
}

export default DropdownMenu;
