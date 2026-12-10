import React, { useRef } from 'react';
import { useAppTheme } from '../context/ThemeContext';

function hexToRgba(hex, alpha = 1) {
  let r = 0, g = 0, b = 0;
  if (hex.length === 7) {
    r = parseInt(hex.slice(1, 3), 16);
    g = parseInt(hex.slice(3, 5), 16);
    b = parseInt(hex.slice(5, 7), 16);
  }
  return `rgba(${r},${g},${b},${alpha})`;
}

function RectangleWidget({
  x = 100,
  y = 100,
  width = 200,
  height = 120,
  bgColor1 = null,
  bgAlpha1 = 1,
  bgColor2 = null,
  bgAlpha2 = 1,
  bgColor3 = null,
  bgAlpha3 = 1,
  gradientAngle = 45,
  borderColor = '#222',
  borderAlpha = 1,
  borderThickness = 4,
  borderRadius = 16,
  zIndex = 10,
  onDoubleClick,
  onMove,
  onResize,
  showGrip = true,
}) {
  const { theme } = useAppTheme();
  const rectRef = useRef(null);

  // Use theme values if not explicitly provided
  const finalBgColor1 = bgColor1 || theme.header?.bg1 || '#4caf50';
  const finalBgColor2 = bgColor2 || theme.header?.bg2 || '#2196f3';
  const finalBgColor3 = bgColor3 || theme.backgrounds?.primary || '#fff';
  // Drag handler for free positioning
  const handleDrag = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    function onMouseMove(ev) {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (onMove) {
        onMove({ x: x + dx, y: y + dy });
      }
    }
    function onMouseUp() {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Resize handler for bottom right grip
  const handleResize = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = width;
    const startHeight = height;
    function onMouseMove(ev) {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (onResize) {
        onResize({ width: Math.max(10, startWidth + dx), height: Math.max(10, startHeight + dy) });
      }
    }
    function onMouseUp() {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Build gradient string
  const gradient = `linear-gradient(${gradientAngle}deg, ${hexToRgba(finalBgColor1, bgAlpha1)}, ${hexToRgba(finalBgColor2, bgAlpha2)}, ${hexToRgba(finalBgColor3, bgAlpha3)})`;
  const border = `${borderThickness}px solid ${hexToRgba(borderColor, borderAlpha)}`;

  return (
    <div
      ref={rectRef}
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        height,
        background: gradient,
        border,
        borderRadius,
        boxSizing: 'border-box',
        cursor: showGrip ? 'move' : 'default',
        zIndex, // Apply zIndex dynamically
        transition: 'box-shadow 0.2s',
        boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
      }}
      onDoubleClick={onDoubleClick}
    >
      {/* Drag grip (edit mode only) */}
      {showGrip && (
        <div
          style={{
            position: 'absolute',
            left: 8,
            top: 8,
            width: 24,
            height: 24,
            background: 'rgba(0,0,0,0.1)',
            borderRadius: '50%',
            cursor: 'grab',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 11,
          }}
          onMouseDown={handleDrag}
          title="Drag to move"
        >
          <svg width="16" height="16"><circle cx="8" cy="8" r="6" fill="#888" /></svg>
        </div>
      )}
      {/* Resize grip in bottom right corner (edit mode only) */}
      {showGrip && (
        <div
          style={{
            position: 'absolute',
            right: 2,
            bottom: 2,
            width: 16,
            height: 16,
            background: '#4caf50',
            borderRadius: 4,
            cursor: 'nwse-resize',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 12,
          }}
          onMouseDown={handleResize}
        >
          <svg width="12" height="12" viewBox="0 0 12 12"><polyline points="2,10 10,10 10,2" style={{fill:'none',stroke:'#fff',strokeWidth:2}} /></svg>
        </div>
      )}
    </div>
  );
}

export default RectangleWidget;
