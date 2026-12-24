// JSON API client for the SpareMe server.

import { t, N_ } from './i18n.js';

async function call(method, path, body) {
  const opts = { method, headers: {}, credentials: 'same-origin', cache: 'no-store' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new Error(N_('The club cannot be reached. Check your connection.'));
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || N_('Request failed ({n})').replace('{n}', res.status));
    err.status = res.status;
    throw err;
  }
  return data;
}

/** An error for the player. The server's details after a colon stay English. */
export function errorText(e) {
  const text = e.message.replace(/: .*/s, '');
  const n = text.match(/\d+/)?.[0];
  const s = t(text.replace(/\d+/, '{n}'), { n });
  return s === text ? e.message : s;
}

export const api = {
  info: () => call('GET', 'api/info'),
  scores: (difficulty = 'all', limit) => call('GET', `api/scores?difficulty=${encodeURIComponent(difficulty)}${limit ? `&limit=${limit}` : ''}`),
  profile: (name) => call('GET', `api/profile?name=${encodeURIComponent(name)}`),
  /** setup: { name, rules, venue, difficulty, raceTo, opponent, tour } */
  create: (setup) => call('POST', 'api/matches', setup),
  frame: (id, report) => call('POST', `api/matches/${id}/frames`, report),
  quit: (id) => call('POST', `api/matches/${id}/quit`, {}),
  // The arcade launcher watches POSTs to /api/scores to know a round ended;
  // "score" is informational (the server uses its own).
  submit: (match, name, score) => call('POST', 'api/scores', { match, name, score }),
};
