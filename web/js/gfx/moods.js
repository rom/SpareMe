// How the pins feel about what happens; the same in 3D and 2D.
// A pin figure has act(mood, pose, seconds), hop(v), d (its data), linked.

/** Returns the last pin standing when it has reason to be smug. */
export function feel(list, sim, kind, o = {}) {
  let last = null;
  for (const p of list) {
    const s = sim.pins[p.i]; if (!s || s.gone || !sim.isUp(s)) continue;
    const sleepy = p.d.special === 'friend', r = Math.random();
    if (kind === 'aim' && !sleepy) p.act(r < 0.3 ? 'nervous' : 'calm', r < 0.2 ? 'hips' : 'rest');
    if (kind === 'coming') p.act(sleepy ? 'asleep' : 'nervous', 'rest');
    if (kind === 'near') { if (p.linked) p.act('scared', 'rest'); else p.act(sleepy ? 'asleep' : r < 0.5 ? 'scream' : 'scared', sleepy ? 'rest' : Math.random() < 0.35 ? 'cover' : 'up'); }
    if (kind === 'laugh') { p.act('laugh', r < 0.5 ? 'point' : 'hips', 2.6); p.hop(); }
    if (kind === 'after') { const one = o.left === 1; p.act(sleepy ? 'asleep' : one ? 'smug' : r < 0.5 ? 'happy' : 'calm', one ? 'hips' : r < 0.3 ? 'wave' : 'rest', one ? 9 : 2.5); if (one) last = p; }
  }
  return last;
}

/** Faces for the physics events. */
export function react(P, e) {
  if (e.type === 'antic') { const p = P[e.pin]; if (!p) return; if (e.kind === 'run') p.act('scream', 'run', 0.8); if (e.kind === 'duck') p.act('scared', 'cover', 0.6); if (e.kind === 'faint') p.act('faint', 'rest', 9); }
  if (e.type === 'ballpin') { const p = P[e.pin]; if (p) { p.act('dizzy', 'rest', 9); p.hop(-2); } }
  if (e.type === 'pinpin') for (const i of [e.a, e.b]) if (P[i] && P[i].mood !== 'dizzy' && P[i].mood !== 'faint') P[i].act(Math.random() < 0.6 ? 'scream' : 'dizzy', 'up', 9);
}
