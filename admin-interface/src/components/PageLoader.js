import React from 'react';
import './PageLoader.css';

/**
 * PageLoader Component
 * 
 * Full-page loading indicator for async page loads.
 * Used as a Suspense fallback.
 * 
 * @param {string} message - Optional loading message
 */
const PageLoader = ({ message = 'Loading...' }) => {
  return (
    <div className="page-loader-container" role="status" aria-live="polite">
      <div className="page-loader-content">
        <div className="page-loader-spinner">
          <div className="spinner-ring"></div>
          <div className="spinner-ring"></div>
          <div className="spinner-ring"></div>
        </div>
        <p className="page-loader-message">{message}</p>
      </div>
    </div>
  );
};

export default PageLoader;
