import React from 'react';
import './CardWidget.css';
import { useAppTheme } from '../context/ThemeContext';

const CardWidget = ({
  title = 'Counter Name',
  ticketNumber = 0,
  borderStyle = '1px solid #222',
  boxShadow = '0 2px 8px rgba(0,0,0,0.15)',
  borderRadius = 12,
  titleBg = null,
  titleFg = '#fff',
  titleSize = 20,
  titleFont = 'Arial',
  titleAlignH = 'center',
  titleAlignV = 'center',
  titlePadding = '12px 16px',
  contentBg = null,
  contentFg = null,
  contentSize = 32,
  contentFont = 'Arial',
  contentAlignH = 'center',
  contentAlignV = 'center',
  contentPadding = '5px',
  width = '100%',
  height = '100%',
}) => {
  const { theme } = useAppTheme();

  // Use theme values if not explicitly provided
  const finalTitleBg = titleBg || theme.header?.bg1 || '#1976d2';
  const finalContentBg = contentBg || theme.backgrounds?.secondary || '#fff';
  const finalContentFg = contentFg || theme.text?.neutral || '#222';

  return (
    <div
      className="card-widget"
      style={{
        border: borderStyle,
        boxShadow,
        borderRadius,
        overflow: 'hidden',
        background: theme.backgrounds?.primary || '#f5f5f5',
        display: 'flex',
        flexDirection: 'column',
        width,
        height,
      }}
    >
      <div
        className="card-widget-title"
        style={{
          background: finalTitleBg,
          color: titleFg,
          fontSize: titleSize,
          fontFamily: titleFont,
          display: 'flex',
          justifyContent: titleAlignH,
          alignItems: titleAlignV,
          padding: titlePadding,
          fontWeight: 'bold',
        }}
      >
        {title}
      </div>
      <div
        className="card-widget-content"
        style={{
          background: finalContentBg,
          color: finalContentFg,
          fontSize: contentSize,
          fontFamily: contentFont,
          display: 'flex',
          justifyContent: contentAlignH === 'center' ? 'center' : (contentAlignH === 'flex-start' ? 'flex-start' : (contentAlignH === 'flex-end' ? 'flex-end' : contentAlignH)),
          alignItems: 'center',
          flex: 1,
          padding: contentPadding,
        }}
      >
        {ticketNumber}
      </div>
    </div>
  );
};

export default CardWidget;
