/**
 * Number shown for a ticket: its label with the service prefix ("A12"), or the plain number
 * for older tickets (backend: helpers/numbering.js).
 */
export const ticketLabel = (t) => (t?.label ? String(t.label) : t?.ticketNumber != null && t.ticketNumber !== ''
  ? String(t.ticketNumber) : t?.number != null ? String(t.number) : '');

/**
 * Number as spoken: "A12" → "A 12", so voices read the letters, then the number
 * ("A douze") instead of guessing a word.
 */
export const spokenNumber = (label) => String(label ?? '').replace(/^([A-Za-z]+)\s*(\d)/, '$1 $2');
