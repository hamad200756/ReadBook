// أدوات مشتركة: قاعدة البيانات، الأيقونات، التطبيع العربي، النوافذ، الإشعارات
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AR = '٠١٢٣٤٥٦٧٨٩';
export const arNum = (n) => String(n).replace(/\d/g, (d) => AR[d]);

/* ---------- IndexedDB ---------- */
const STORES = ['books', 'files', 'annots', 'notes', 'vocab', 'shelves', 'texts', 'stats'];
let dbp;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    let rq;
    try { rq = indexedDB.open('qimatr', 1); } catch (e) { return rej(e); }
    rq.onupgradeneeded = () => {
      const d = rq.result;
      for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return dbp;
}
const mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));
let memOnly = false;
async function tx(store, mode, fn) {
  if (memOnly) return fn(null, mem[store]);
  try {
    const d = await open();
    return await new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const os = t.objectStore(store);
      let out;
      Promise.resolve(fn(os)).then((v) => (out = v));
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
    });
  } catch (e) {
    console.warn('IndexedDB unavailable, using memory', e);
    memOnly = true;
    return fn(null, mem[store]);
  }
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export const db = {
  get: (s, id) => tx(s, 'readonly', (os, m) => (m ? m.get(id) : req(os.get(id)))),
  all: (s) => tx(s, 'readonly', (os, m) => (m ? [...m.values()] : req(os.getAll()))),
  put: (s, v) => tx(s, 'readwrite', (os, m) => (m ? m.set(v.id, v) : req(os.put(v)))),
  del: (s, id) => tx(s, 'readwrite', (os, m) => (m ? m.delete(id) : req(os.delete(id)))),
  clear: (s) => tx(s, 'readwrite', (os, m) => (m ? m.clear() : req(os.clear()))),
};

/* ---------- الإعدادات ---------- */
const DEF = {
  viewMode: 'page', theme: 'light', toolsVisible: false, toolbarPos: 'bottom', autoNight: false,
  warmth: 0.15, dir: 'rtl', cropMargins: false, splitSpreads: false, eink: false,
  tapRight: 'auto', tapCenter: 'menu', tapLeft: 'auto', keyNext: '', keyPrev: '',
  ttsRate: 1, ttsVoice: '', ttsRules: [{ from: 'ص', to: 'صفحة' }], autoHide: true,
  rulerH: 64, scrollSpeed: 30, largeFont: 30, dailyGoal: 20, sort: 'opened',
};
let S = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('qimatr-settings') || '{}') }; } catch {}
export const settings = new Proxy(S, {
  set(t, k, v) { t[k] = v; try { localStorage.setItem('qimatr-settings', JSON.stringify(t)); } catch {} return true; },
});

/* ---------- التطبيع العربي ---------- */
const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
export function normChar(c) {
  if ('أإآٱ'.includes(c)) return 'ا';
  if (c === 'ة') return 'ه';
  if (c === 'ى') return 'ي';
  if (c === 'ؤ') return 'و';
  if (c === 'ئ') return 'ي';
  return c.toLowerCase();
}
export const norm = (s) => String(s || '').replace(TASHKEEL, '').replace(/[أإآٱةىؤئ]/g, normChar).toLowerCase();
// تطبيع مع خريطة المواضع للعودة إلى النص الأصلي
export function normMap(s) {
  let out = '', map = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/[ؐ-ًؚ-ٰٟۖ-ۭـ]/.test(c)) continue;
    out += normChar(c); map.push(i);
  }
  return { out, map };
}
export function findAll(text, q) {
  const nq = norm(q).trim();
  if (!nq) return [];
  const { out, map } = normMap(text);
  const res = [];
  let i = out.indexOf(nq);
  while (i !== -1 && res.length < 500) {
    res.push({ start: map[i], end: map[i + nq.length - 1] + 1 });
    i = out.indexOf(nq, i + nq.length);
  }
  return res;
}
export function snippet(text, start, end, pad = 50) {
  const a = Math.max(0, start - pad), b = Math.min(text.length, end + pad);
  return (a > 0 ? '…' : '') + esc(text.slice(a, start)) + '<mark>' + esc(text.slice(start, end)) + '</mark>' + esc(text.slice(end, b)) + (b < text.length ? '…' : '');
}

/* ---------- الأيقونات ---------- */
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17h.01"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  home: '<path d="m3 11 9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  library: '<path d="M5 4v16M9 4v16M13 5l4 15M19 20H3"/>',
  notebook: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M12 8h4M12 12h4"/>',
  back: '<path d="m9 18 6-6-6-6"/>',
  fwd: '<path d="m15 18-6-6 6-6"/>',
  dots: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.2-4-7.8-9-7.8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>',
  updown: '<path d="m8 7 4-4 4 4M8 17l4 4 4-4M12 3v18"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  speaker: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  aa: '<path d="M3 19 8 5l5 14M4.8 14h6.4"/><path d="M14 19l3.5-9 3.5 9M15.2 16h4.6"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  eraser: '<path d="m7 21-4-4L14 6l6 6-9 9z"/><path d="M7 21h13M10 10l6 6"/>',
  sticker: '<path d="M15 3H7a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h6l8-8V7a4 4 0 0 0-4-4z"/><path d="M13 21v-4a4 4 0 0 1 4-4h4"/>',
  highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  sign: '<path d="M3 17c3-6 5-9 6-9s-1 8 1 8 3-5 4-5 0 4 2 4 3-2 5-2"/><path d="M3 21h18"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  pause: '<path d="M8 4v16M16 4v16"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  scan: '<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M4 12h16"/>',
  ocr: '<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/><path d="M8 9h8M12 9v7"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  map: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  quote: '<path d="M10 7H6a2 2 0 0 0-2 2v3h5v5H4M20 7h-4a2 2 0 0 0-2 2v3h5v5h-5"/>',
  word: '<path d="M4 19V5a2 2 0 0 1 2-2h12v14H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h12"/><path d="M9 8h5"/>',
  note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  shelf: '<path d="M3 20h18M3 12h18M6 12V5h3v7M11 12V7h3v5M16 20v-6h3v6M6 20v-5h3v5"/>',
  sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  zoomin: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M8 11h6M11 8v6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  cards: '<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 2h12a2 2 0 0 1 2 2v12"/>',
  move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
  logo: '<path d="M3 6.5C5.5 5 8.5 5 12 7c3.5-2 6.5-2 9-.5V19c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5z"/><path d="M12 7v12.5"/>',
};
export const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

/* ---------- الإشعارات ---------- */
let toastT;
export function toast(msg, ms = 2600) {
  let t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- الأوراق (Sheets) ---------- */
export function sheet({ title, body = '', full = false, onClose, cls = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet ${full ? 'full' : ''} ${cls}" role="dialog" aria-label="${esc(title)}">
    <header class="sheet-h"><h2>${esc(title)}</h2><button class="ib close" aria-label="إغلاق">${icon('x')}</button></header>
    <div class="sheet-b">${body}</div></div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  const close = () => {
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 220);
    onClose && onClose();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape' && wrap === $$('.sheet-wrap').pop()) close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('.close').onclick = close;
  return { el: wrap.querySelector('.sheet-b'), root: wrap, close };
}

// حوار نصي بديل لـ prompt
export function ask(title, { value = '', placeholder = '', multiline = false, ok = 'حفظ', fields } = {}) {
  return new Promise((res) => {
    const fs = fields || [{ key: 'v', value, placeholder, multiline }];
    const s = sheet({
      title,
      body: `<form class="form">${fs.map((f) => `<label>${f.label ? `<span>${esc(f.label)}</span>` : ''}${f.multiline
        ? `<textarea name="${f.key}" rows="3" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`
        : `<input name="${f.key}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`}</label>`).join('')}
        <div class="row end"><button type="button" class="btn ghost cancel">إلغاء</button><button class="btn primary">${esc(ok)}</button></div></form>`,
      onClose: () => res(done),
    });
    let done = null;
    const form = s.el.querySelector('form');
    setTimeout(() => form.querySelector('input,textarea')?.focus(), 50);
    form.querySelector('.cancel').onclick = () => s.close();
    form.onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      done = fields ? d : d.v;
      s.close();
    };
  });
}
export function confirmBox(title, msg, ok = 'نعم') {
  return new Promise((res) => {
    let v = false;
    const s = sheet({ title, body: `<p class="muted">${esc(msg)}</p><div class="row end"><button class="btn ghost no">إلغاء</button><button class="btn danger yes">${esc(ok)}</button></div>`, onClose: () => res(v) });
    s.el.querySelector('.no').onclick = () => s.close();
    s.el.querySelector('.yes').onclick = () => { v = true; s.close(); };
  });
}

// مجموعة أزرار مقسّمة
export function seg(name, opts, cur) {
  return `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${esc(v)}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
export function bindSeg(root, fn) {
  root.querySelectorAll('.seg').forEach((sg) => sg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    sg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    fn(sg.dataset.seg, b.dataset.v, b);
  }));
}

export function download(blob, name) {
  if (window.NativeApp) { import('./native.js').then((m) => m.nativeSave(blob, name)); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('نُسخ النص'); }
  catch { toast('تعذّر النسخ'); }
}
export function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// سجل إحصاءات القراءة
export async function logReading(pages = 0, seconds = 0) {
  const id = today();
  const r = (await db.get('stats', id)) || { id, pages: 0, seconds: 0 };
  r.pages += pages; r.seconds += seconds;
  await db.put('stats', r);
}

// هل الكتاب في المسار الحالي؟ (حدث عام بسيط)
export const bus = new EventTarget();
export const emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));
