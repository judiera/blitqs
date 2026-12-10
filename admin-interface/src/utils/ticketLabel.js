/**
 * Number shown for a ticket: its label with the service prefix ("A12"), or the plain number
 * for tickets created before prefixes existed (backend: helpers/numbering.js).
 */
export const ticketLabel = (t) => (t?.label ? String(t.label) : t?.number != null ? String(t.number) : '');

export default ticketLabel;
