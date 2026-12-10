import React, { useRef } from 'react';
import { useAppTheme } from '../context/ThemeContext';

function LineWidget({
  borderColor = null,
  borderStyle = 'solid',
  borderThickness = 2,
  startX = 100,
  startY = 100,
  endX = 300,
  endY = 100,
  zIndex = 2,
  onDoubleClick,
  onMovePin,
  showPins = true,
  scale = 1,
}) {
  const { theme } = useAppTheme();
  const svgRef = useRef(null);

  // Use theme value if not explicitly provided
  const finalBorderColor = borderColor || theme.header?.bg1 || '#000';

  // Drag handlers for pins
  const handleDragPin = (pin) => (e) => {
    e.preventDefault();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    function onMouseMove(ev) {
      const dx = Math.round((ev.clientX - startClientX) / scale);
      const dy = Math.round((ev.clientY - startClientY) / scale);
      if (onMovePin) {
        if (pin === 'start') {
          onMovePin({ startX: startX + dx, startY: startY + dy });
        } else {
          onMovePin({ endX: endX + dx, endY: endY + dy });
        }
      }
    }
    function onMouseUp() {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const width = Math.abs(endX - startX) || 1;
  const height = Math.abs(endY - startY) || 1;
  const left = Math.min(startX, endX);
  const top = Math.min(startY, endY);

  return (
    <div
      style={{
        position: 'absolute',
        left,
        top,
        width: width + borderThickness * 2,
        height: height + borderThickness * 2,
        pointerEvents: 'auto',
        zIndex,
      }}
      onDoubleClick={onDoubleClick}
      title="Line Widget"
    >
      <svg
        ref={svgRef}
        width={width + borderThickness * 2}
        height={height + borderThickness * 2}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}
      >
        <line
          x1={startX < endX ? borderThickness : width + borderThickness}
          y1={startY < endY ? borderThickness : height + borderThickness}
          x2={endX > startX ? width + borderThickness : borderThickness}
          y2={endY > startY ? height + borderThickness : borderThickness}
          stroke={finalBorderColor}
          strokeWidth={borderThickness}
          strokeDasharray={borderStyle === 'dashed' ? '8,4' : borderStyle === 'dotted' ? '2,2' : borderStyle === 'double' ? '4,2,2,2' : '0'}
        />
        {showPins && (
          <>
            {/* Start pin */}
            <circle
              cx={startX < endX ? borderThickness : width + borderThickness}
              cy={startY < endY ? borderThickness : height + borderThickness}
              r={8 * Math.max(1, 1 / scale)}
              fill="#4caf50"
              style={{ cursor: 'pointer' }}
              onMouseDown={handleDragPin('start')}
            />
            {/* End pin */}
            <circle
              cx={endX > startX ? width + borderThickness : borderThickness}
              cy={endY > startY ? height + borderThickness : borderThickness}
              r={8 * Math.max(1, 1 / scale)}
              fill="#2196f3"
              style={{ cursor: 'pointer' }}
              onMouseDown={handleDragPin('end')}
            />
          </>
        )}
      </svg>
    </div>
  );
}

export default LineWidget;
