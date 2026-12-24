// JSON API client for the Spare Me! server.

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
    throw new Error(N_('The bowling hall does not answer. Check your connection.'));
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
// what the server may answer
N_('level {n} is still locked'); N_('that was too fast to be true'); N_('all lanes are taken, please try again later'); N_('this game has ended or expired');
N_('please enter a name'); N_('the name may have at most {n} characters'); N_('the name may only contain letters, digits, spaces and - _ . \''); N_('slow down'); N_('this game is already over'); N_('the game is not over'); N_('the game is not finished'); N_('this score was already submitted'); N_('internal error');

export const api = {
  info: () => call('GET', 'api/info'),
  scores: (difficulty = 'all') => call('GET', `api/scores?difficulty=${encodeURIComponent(difficulty)}`),
  profile: (name) => call('GET', `api/profile?name=${encodeURIComponent(name)}`),
  /** setup: { name, mode, rules, difficulty, alley, length, level, bowler, rivals } */
  create: (setup) => call('POST', 'api/games', setup),
  /** report: { rounds, won, rival } or { throws, pins, done } */
  finish: (id, report) => call('POST', `api/games/${id}/finish`, report),
  // The arcade launcher watches POSTs to /api/scores to know that a round
  // ended; score and difficulty are informational (the server uses its own).
  submit: (game, name, score, difficulty) => call('POST', 'api/scores', { game, name, score, difficulty }),
};
