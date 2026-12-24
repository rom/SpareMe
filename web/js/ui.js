// Small DOM helpers shared by all screens. No framework: elements are
// built with h() and screens replace the contents of #app.

import { locale, onLang } from './i18n.js';

/**
 * Create an element. props: class, text, html (trusted strings only),
 * on<Event> handlers, dataset via data-*, attributes otherwise.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** Format a number: 1234567 -> "1,234,567"; compact=true -> "1.2M". */
export function fmtNum(n, compact = false) {
  n = Math.round(Number(n) || 0);
  if (compact && Math.abs(n) >= 100000) {
    const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (const [v, s] of units) if (Math.abs(n) >= v) return (n / v).toFixed(n % v === 0 ? 0 : 1).replace(/\.0$/, '') + s;
  }
  return n.toLocaleString(locale());
}

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Show a short message at the top of the screen. */
export function toast(msg, kind = 'info', ms = 2600) {
  const root = document.getElementById('toast-root');
  const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, msg);
  root.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); }, ms);
}

let modalStack = [];

/**
 * Open a modal dialog. Returns { el, close }. onClose runs once.
 * opts: { title, body (Node), actions: [{label, primary, onClick}], dismissable, className }
 * texts() returns the title, body and actions; it runs again when the language changes.
 */
export function modal(opts, texts) {
  const root = document.getElementById('modal-root');
  const prevFocus = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    modalStack = modalStack.filter((m) => m !== api);
    wrap.classList.remove('in');
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 250);
    if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
    opts.onClose && opts.onClose();
  };
  const box = h('div', { class: `modal ${opts.className || ''}`, role: 'dialog', 'aria-modal': 'true' });
  const fill = () => {
    const { title, body, actions } = texts();
    box.setAttribute('aria-label', title);
    box.replaceChildren(
      h('h2', { class: 'modal-title' }, title),
      h('div', { class: 'modal-body' }, body),
      h('div', { class: 'modal-actions' }, actions.map((a) =>
        h('button', { class: `btn ${a.primary ? 'btn-primary' : ''} ${a.className || ''}`, onClick: () => { a.onClick ? a.onClick(close) : close(); } }, a.label))));
  };
  fill();
  const wrap = h('div', { class: 'modal-wrap', onClick: (e) => { if (e.target === wrap && opts.dismissable !== false) close(); } }, box);
  root.append(wrap);
  const focus = () => {
    const f = box.querySelector('[autofocus]') || box.querySelector('.btn-primary') || box.querySelector('button, input, select, [tabindex]');
    if (f) f.focus({ preventScroll: true });
  };
  requestAnimationFrame(() => {
    wrap.classList.add('in');
    focus();
  });
  const api = { el: box, close, dismissable: opts.dismissable !== false, relabel: () => { fill(); focus(); } };
  modalStack.push(api);
  return api;
}

onLang(() => modalStack.forEach((m) => m.relabel()));

export function topModal() { return modalStack[modalStack.length - 1] || null; }

/** Animate a number in an element from its current value to `to`. */
export function countTo(el, to, ms = 600, fmt = (v) => fmtNum(v)) {
  const from = Number(el.dataset.value || 0);
  el.dataset.value = String(to);
  if (ms <= 0 || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (p < 1 && el.dataset.value === String(to)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Spatial keyboard/gamepad navigation between focusable elements of a
 * container: returns the element nearest in the given direction.
 */
export function navigate(dir, root = document) {
  const items = $$('button:not([disabled]), [tabindex]:not([tabindex="-1"]), input:not([type=hidden]):not([disabled]), select:not([disabled]), a[href]', root)
    .filter((e) => e.offsetParent !== null && !e.closest('[inert]'));
  if (!items.length) return null;
  const cur = document.activeElement;
  if (!cur || !items.includes(cur)) { items[0].focus(); return items[0]; }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const e of items) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    let main, cross;
    if (dir === 'left') { main = -dx; cross = Math.abs(dy); }
    else if (dir === 'right') { main = dx; cross = Math.abs(dy); }
    else if (dir === 'up') { main = -dy; cross = Math.abs(dx); }
    else { main = dy; cross = Math.abs(dx); }
    if (main <= 2) continue;
    const score = main + cross * 2.2;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  return best;
}

/** A segmented control: options [{value,label,hint}] */
export function segmented(options, value, onChange, cls = '') {
  const wrap = h('div', { class: `seg ${cls}`, role: 'radiogroup' });
  const render = () => {
    wrap.replaceChildren(...options.map((o) => h('button', {
      class: `seg-btn ${o.value === value ? 'on' : ''}`, role: 'radio', 'aria-checked': o.value === value ? 'true' : 'false',
      title: o.hint || '', onClick: () => { value = o.value; render(); onChange(o.value); },
    }, o.label, o.sub ? h('small', {}, o.sub) : null)));
  };
  render();
  wrap.set = (v) => { value = v; render(); };
  return wrap;
}

/** A labelled range slider. */
export function slider({ min = 0, max = 1, step = 0.05, value, label, fmt = (v) => Math.round(v * 100) + '%', onInput }) {
  const out = h('output', {}, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value, 'aria-label': label,
    onInput: (e) => { const v = Number(e.target.value); out.textContent = fmt(v); onInput(v); } });
  return h('label', { class: 'slider' }, h('span', {}, label), input, out);
}

/** A toggle switch. */
export function toggle(label, value, onChange, hint = '') {
  const input = h('input', { type: 'checkbox', role: 'switch', onChange: (e) => onChange(e.target.checked) });
  input.checked = !!value;
  return h('label', { class: 'toggle', title: hint }, input, h('span', { class: 'toggle-track' }, h('span', { class: 'toggle-knob' })), h('span', { class: 'toggle-label' }, label, hint ? h('small', {}, hint) : null));
}
