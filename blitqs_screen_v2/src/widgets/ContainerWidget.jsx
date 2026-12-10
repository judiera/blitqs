
import React, { useEffect, useState } from 'react';
import CardWidget from './CardWidget.jsx';
import './ContainerWidget.css';
import { fetchAssignedTickets } from './ticketApi';
import { callsFilter } from '../utils/layoutsApi';
import { useAppTheme } from '../context/ThemeContext';
import { ticketLabel } from '../utils/ticketLabel';



const ContainerWidget = ({
  x = 100,
  y = 100,
  width = 520,
  height = 180,
  border = null,
  borderRadius = 16,
  background = null,
  backgroundStyle = '',
  borderStyle = '',
  gap = 16,
  padding = 16,
  maxCardCount = 5,
  direction = 'horizontal', // 'horizontal' or 'vertical'
  refreshInterval = 5000, // Refresh interval in milliseconds (default 5 seconds)
  cardProps = {}, // Global card design properties
  screenId = '', // Target display screen identifier
}) => {
  const { theme } = useAppTheme();
  const [tickets, setTickets] = useState([]);
  const [ticketHistory, setTicketHistory] = useState([]); // Keep history of displayed tickets

  // Use theme values if not explicitly provided
  const finalBorder = border || `2px solid ${theme.header?.bg1 || '#1976d2'}`;
  const finalBackground = background || theme.backgrounds?.primary || '#f0f4ff';

  // Calculate card dimensions dynamically based on container size, orientation, and max cards
  const calculateCardDimensions = () => {
    // Account for padding and gaps
    const totalPadding = padding * 2; // left + right or top + bottom
    const totalGaps = gap * Math.max(0, maxCardCount - 1);
    const availableSpace = direction === 'horizontal' 
      ? width - totalPadding - totalGaps 
      : height - totalPadding - totalGaps;
    
    if (direction === 'horizontal') {
      // Cards arranged side by side
      const cardWidth = Math.max(100, availableSpace / maxCardCount); // Minimum 100px per card
      const cardHeight = height - totalPadding; // Use full height of container
      return { width: cardWidth, height: cardHeight };
    } else {
      // Cards stacked vertically
      const cardWidth = width - totalPadding; // Use full width of container
      const cardHeight = Math.max(100, availableSpace / maxCardCount); // Minimum 100px per card
      return { width: cardWidth, height: cardHeight };
    }
  };

  const calculatedDimensions = calculateCardDimensions();
  
  // Update ticket history: add new tickets to the top, keep last maxCardCount
  useEffect(() => {
    if (!tickets || tickets.length === 0) return;
    
    setTicketHistory((prevHistory) => {
      // Get IDs of tickets already in history
      const historyIds = prevHistory.map(t => t.id);
      
      // Find new tickets (not in history yet)
      const newTickets = tickets.filter(t => !historyIds.includes(t.id));
      
      if (newTickets.length === 0) return prevHistory; // No new tickets
      
      console.log('[ContainerWidget] New tickets detected:', newTickets.length);
      
      // Add new tickets to the top and keep only last maxCardCount
      const updatedHistory = [...newTickets, ...prevHistory].slice(0, maxCardCount);
      return updatedHistory;
    });
  }, [tickets, maxCardCount]);
  
  useEffect(() => {
    let mounted = true;
    
    const fetchTickets = () => {
      console.log('[ContainerWidget] Fetching tickets...');
      fetchAssignedTickets(callsFilter(screenId))
        .then((data) => {
          console.log('[ContainerWidget] Tickets received:', data);
          if (mounted) setTickets(Array.isArray(data) ? data : []);
        })
        .catch((err) => {
          console.error('[ContainerWidget] Error fetching tickets:', err.message || err);
          if (mounted) setTickets([]);
        });
    };
    
    // Fetch immediately on mount
    console.log('[ContainerWidget] Component mounted, fetching tickets immediately');
    fetchTickets();
    
    // Set up polling if refreshInterval > 0
    let interval;
    if (refreshInterval > 0) {
      console.log('[ContainerWidget] Setting up polling every', refreshInterval, 'ms');
      interval = setInterval(fetchTickets, refreshInterval);
    }
    
    return () => {
      mounted = false;
      if (interval) clearInterval(interval);
    };
  }, [refreshInterval, screenId]);

  // Compose background and border style, using theme as fallback
  const bg = backgroundStyle ? backgroundStyle : finalBackground;
  const brd = borderStyle ? borderStyle : finalBorder;
  return (
    <div
      className="container-widget"
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        height,
        background: bg,
        border: brd,
        borderRadius,
        display: 'flex',
        flexDirection: direction === 'vertical' ? 'column' : 'row',
        alignItems: 'center',
        gap,
        padding,
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {ticketHistory.length === 0 && (
        // Nothing called yet: say so instead of showing an empty box
        <div
          style={{
            flex: 1,
            alignSelf: 'stretch',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            color: '#94a3b8',
            fontSize: Math.max(16, Math.round(Math.min(width, height) * 0.06)),
            fontFamily: "'Segoe UI', Arial, sans-serif",
            lineHeight: 1.4,
          }}
        >
          En attente du prochain appel
          <br />
          Waiting for the next call
        </div>
      )}
      {ticketHistory.map((ticket, i) => {
        // Use dynamically calculated dimensions based on container layout
        const cardWidth = `${calculatedDimensions.width}px`;
        const cardHeight = `${calculatedDimensions.height}px`;
        
        console.log('[ContainerWidget] Card dimensions:', { cardWidth, cardHeight, maxCardCount, direction, containerWidth: width, containerHeight: height });
        
        return (
          <CardWidget
            key={ticket.id || i}
            title={ticket.counterName || 'Counter'}
            ticketNumber={ticketLabel(ticket)}
            width={cardWidth}
            height={cardHeight}
            borderStyle={cardProps.borderStyle}
            boxShadow={cardProps.boxShadow}
            borderRadius={cardProps.borderRadius}
            titleBg={cardProps.titleBg}
            titleFg={cardProps.titleFg}
            titleSize={cardProps.titleSize}
            titleFont={cardProps.titleFont}
            titleAlignH={cardProps.titleAlignH}
            titleAlignV={cardProps.titleAlignV}
            titlePadding={cardProps.titlePadding}
            contentBg={cardProps.contentBg}
            contentFg={cardProps.contentFg}
            contentSize={cardProps.contentSize}
            contentFont={cardProps.contentFont}
            contentAlignH={cardProps.contentAlignH}
            contentAlignV={cardProps.contentAlignV}
            contentPadding={cardProps.contentPadding}
          />
        );
      })}
    </div>
  );
};

export default ContainerWidget;
