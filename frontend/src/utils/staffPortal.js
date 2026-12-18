// The same frontend can be deployed as a dedicated staff site while sharing the API.
export const STAFF_PORTAL = import.meta.env.VITE_STAFF_PORTAL === 'true';
export const STAFF_WORKSPACE_URL = import.meta.env.VITE_STAFF_WORKSPACE_URL || '/team';
export const MAIN_APP_URL = import.meta.env.VITE_MAIN_APP_URL || '/';

export function staffDestination(from) {
  return STAFF_PORTAL || from === '/team' || from === '/team/' ? '/team' : null;
}
