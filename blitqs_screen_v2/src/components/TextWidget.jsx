import React, { useState, useEffect } from 'react';
import { replaceVariables } from '../utils/systemVariables';
import { useAppTheme } from '../context/ThemeContext';

function hexToRgba(hex, alpha = 1) {
  if (typeof hex !== 'string') return `rgba(0,0,0,${alpha})`;
  let h = hex.trim();
  if (/^#[0-9a-f]{3}$/i.test(h)) h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  if (!/^#[0-9a-f]{6}$/i.test(h)) return h; // already rgb()/named: use as is
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end' };

/**
 * Text block. Supports variables such as [company_name], [time], [date], [day], [month], [year]
 * (dates follow `lang`: fr / mg / en).
 */
function TextWidget({
  text,
  fontSize,
  fontFamily,
  fontStyle,                 // legacy: 'normal' | 'bold' | 'italic'
  fontWeight = null,         // 400..900 (overrides fontStyle bold)
  italic = null,
  fontColor = null,
  bgColor1 = null,
  bgColor2 = null,
  bgAlpha1 = 1,
  bgAlpha2 = 1,
  transparentBg = false,
  orientation,
  align = 'center',          // left | center | right
  verticalAlign = 'center',  // top | center | bottom
  padding = 8,
  letterSpacing = 0,
  lineHeight = 1.2,
  uppercase = false,
  textShadow = false,
  lang = 'fr',
  borderStyle = 'none',
  borderColor = 'transparent',
  borderThickness = 0,
  borderRadius = 8,
  boxShadow = '0 2px 8px rgba(0,0,0,0.2)',
}) {
  const { theme } = useAppTheme();
  // Hide [variables] until their values are loaded, instead of flashing the raw tokens
  const [displayText, setDisplayText] = useState(() => (text || '').replace(/\[[a-z_]+\]/gi, ''));

  const finalFontColor = fontColor || theme.text?.neutral || '#fff';
  const finalBgColor1 = bgColor1 || theme.header?.bg1 || '#4caf50';
  const finalBgColor2 = bgColor2 || theme.header?.bg2 || '#2196f3';

  // Replace variables; refresh every second only when the text contains one
  useEffect(() => {
    let alive = true;
    const update = async () => {
      const processed = await replaceVariables(text, { lang });
      if (alive) setDisplayText(processed);
    };
    update();
    const hasVars = /\[[a-z_]+\]/i.test(text || '');
    const id = hasVars ? setInterval(update, 1000) : null;
    return () => { alive = false; if (id) clearInterval(id); };
  }, [text, lang]);

  const background = transparentBg
    ? 'transparent'
    : `linear-gradient(135deg, ${hexToRgba(finalBgColor1, bgAlpha1)}, ${hexToRgba(finalBgColor2, bgAlpha2)})`;
  const weight = fontWeight || (fontStyle === 'bold' ? 700 : 400);
  const isItalic = italic ?? fontStyle === 'italic';

  return (
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: verticalAlign === 'top' ? 'flex-start' : verticalAlign === 'bottom' ? 'flex-end' : 'center',
      justifyContent: JUSTIFY[align] || 'center',
      padding,
      fontSize: fontSize || '2em',
      fontFamily: fontFamily || "'Segoe UI', Arial, sans-serif",
      fontStyle: isItalic ? 'italic' : 'normal',
      fontWeight: weight,
      letterSpacing: `${letterSpacing}px`,
      lineHeight,
      textTransform: uppercase ? 'uppercase' : 'none',
      textShadow: textShadow ? '0 2px 10px rgba(0,0,0,0.45)' : 'none',
      color: finalFontColor,
      background,
      borderRadius: `${borderRadius}px`,
      border: `${borderThickness}px ${borderStyle} ${borderColor}`,
      boxShadow: transparentBg ? 'none' : boxShadow,
      writingMode: orientation === 'vertical' ? 'vertical-rl' : 'horizontal-tb',
      textAlign: align,
      whiteSpace: 'pre-wrap',
      overflow: 'hidden',
      boxSizing: 'border-box',
    }}>
      {displayText}
    </div>
  );
}

export default TextWidget;
