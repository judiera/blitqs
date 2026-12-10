import React from 'react';
import './EmergencyAlertWidget.css';

/**
 * EmergencyAlertWidget
 * Full-screen overlay for emergency alerts with blinking animation.
 * Triggered by admin, receives alert data as prop.
 * Supports 3 languages: English, French, Malagasy.
 */
function EmergencyAlertWidget({
  alert,
  language = 'en',
  titleFontSize = 48,
  contentFontSize = 32,
}) {
  if (!alert) return null;

  // Parse color from r,g,b,a format
  const colorParts = (alert.color || '255,0,0,1').split(',');
  const r = colorParts[0] || 255;
  const g = colorParts[1] || 0;
  const b = colorParts[2] || 0;
  const a = colorParts[3] || 1;
  const rgbaColor = `rgba(${r},${g},${b},${a})`;
  const blinkingDuration = (alert.blinkingIntervalMs || 500) * 2; // Total duration for one blink cycle

  // Collect all available language messages
  const messages = [];
  if (alert.messageEn) messages.push({ lang: 'EN', text: alert.messageEn });
  if (alert.messageFr) messages.push({ lang: 'FR', text: alert.messageFr });
  if (alert.messageMg) messages.push({ lang: 'MG', text: alert.messageMg });

  return (
    <div 
      className="emergency-alert fixed"
      style={{ background: rgbaColor }}
    >
      <div className="emergency-alert-content">
        <div 
          className="emergency-alert-title"
          style={{
            fontSize: `${titleFontSize}px`,
            animation: `emergencyBlink ${blinkingDuration}ms infinite`,
          }}
        >
          ⚠️ {alert.title}
        </div>
        <div className="emergency-alert-messages">
          {messages.map((msg, index) => (
            <React.Fragment key={msg.lang}>
              <div 
                className="emergency-alert-message"
                style={{
                  fontSize: `${contentFontSize}px`,
                  animation: `emergencyBlink ${blinkingDuration}ms infinite`,
                }}
              >
                {msg.text}
              </div>
              {index < messages.length - 1 && (
                <hr className="message-separator" style={{
                  animation: `emergencyBlink ${blinkingDuration}ms infinite`,
                }} />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

export default EmergencyAlertWidget;
