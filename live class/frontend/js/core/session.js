// Who is signed in, what they may see, and the roles used across the app.
import { api } from './api.js';
import { app } from './state.js';

export const ROLE_LABEL = {
  student: 'Learner',
  trainer: 'Trainer',
  admin: 'Administrator',
  auditor: 'Auditor',
  assessor: 'Assessor',
};
export const roleLabel = r => ROLE_LABEL[r] || r;
export const isStaffRole = role => role === 'trainer' || role === 'admin';

export async function loadMe() {
  const r = await api.get('/api/v1/auth/me', { quiet401: true });
  try {
    localStorage.setItem('lc_me', JSON.stringify(r.user));
  } catch {
    /* ignore */
  }
  app.set({ me: r.user });
  return r.user;
}

export function cachedMe() {
  try {
    return JSON.parse(localStorage.getItem('lc_me') || 'null');
  } catch {
    return null;
  }
}

export async function signOut() {
  await api.post('/api/v1/auth/logout').catch(() => {});
  api.setToken(null);
  try {
    localStorage.removeItem('lc_me');
  } catch {
    /* ignore */
  }
  app.set({ me: null, unread: 0 });
}

// What a person's relation to one class means for the room.
export function relationInfo(rel) {
  const staff = ['lead', 'co', 'admin'].includes(rel);
  return {
    staff,
    assessor: rel === 'assessor',
    lead: rel === 'lead',
    observer: rel === 'observer',
    learner: rel === 'student',
  };
}
