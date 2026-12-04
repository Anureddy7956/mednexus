let seq = 0;
/** Unique-enough local id for client-side messages. */
export const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;
