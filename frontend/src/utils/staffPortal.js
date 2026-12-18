// The same frontend can be deployed as a dedicated staff site while sharing the API.
export const STAFF_PORTAL = import.meta.env.VITE_STAFF_PORTAL === 'true';
export const STAFF_WORKSPACE_URL = import.meta.env.VITE_STAFF_WORKSPACE_URL || '/team';
export const MAIN_APP_URL = import.meta.env.VITE_MAIN_APP_URL || '/';

export function staffDestination(from) {
  const valid = value => typeof value === 'string' && (/^\/team\/?$/.test(value) || /^\/team\/invite#token=[A-Za-z0-9_-]{43}$/.test(value));
  if (valid(from)) return from;
  try { const pending = sessionStorage.getItem('staff_invitation'); if (valid(pending)) return pending; } catch { /* Storage is optional. */ }
  return STAFF_PORTAL ? '/team' : null;
}
