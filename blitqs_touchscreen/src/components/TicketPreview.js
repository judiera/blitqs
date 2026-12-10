import React from 'react';
import './TicketPreview.css';

const TicketPreview = ({ formData }) => {
  const formatDate = () => {
    const now = new Date();
    return now.toLocaleDateString('fr-FR');
  };

  const formatTime = () => {
    const now = new Date();
    return now.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  return (
    <div className="ts-ticket-preview">
      <h4>Preview (58mm / 88mm)</h4>
      <div className={`ts-preview-container ts-preview-${formData.ticketPaperWidth}mm`}>
        <div className="ts-preview-card"
          style={{
            '--preview-company-size': `${formData.ticketCompanyFontSize}px`,
            '--preview-site-size': `${formData.ticketSiteFontSize}px`,
            '--preview-datetime-size': `${formData.ticketDateTimeFontSize}px`,
            '--preview-title-size': `${formData.ticketTitleFontSize}px`,
            '--preview-number-size': `${formData.ticketNumberFontSize}px`,
            '--preview-service-size': `${formData.ticketServiceFontSize}px`,
            '--preview-thanks-size': `${formData.ticketThanksFontSize}px`,
            '--preview-line-spacing': formData.ticketLineSpacing,
          }}>
          
          {formData.ticketShowCompany === 'true' && (
            <div className="ts-preview-company">COMPANY NAME</div>
          )}
          
          {formData.ticketShowSite === 'true' && (
            <div className="ts-preview-site">Location</div>
          )}
          
          {formData.ticketShowDateTime === 'true' && (
            <div className="ts-preview-datetime">
              {formatDate()} {formatTime()}
            </div>
          )}
          
          {(formData.ticketShowCompany === 'true' || formData.ticketShowSite === 'true' || formData.ticketShowDateTime === 'true') && 
           (formData.ticketShowTitle === 'true' || formData.ticketShowNumber === 'true' || formData.ticketShowService === 'true') && (
            <div className="ts-preview-separator"></div>
          )}
          
          {formData.ticketShowTitle === 'true' && (
            <div className="ts-preview-title">YOUR TICKET</div>
          )}
          
          {formData.ticketShowNumber === 'true' && (
            <div className="ts-preview-number">A123</div>
          )}
          
          {formData.ticketShowService === 'true' && (
            <div className="ts-preview-service">Customer Service</div>
          )}
          
          {(formData.ticketShowTitle === 'true' || formData.ticketShowNumber === 'true' || formData.ticketShowService === 'true') && 
           formData.ticketShowThanks === 'true' && (
            <div className="ts-preview-separator"></div>
          )}
          
          {formData.ticketShowThanks === 'true' && (
            <div className="ts-preview-thanks">
              {formData.ticketThanksText}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TicketPreview;
