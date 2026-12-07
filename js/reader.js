// القارئ: العرض، التقليب، الإيماءات، البحث، العلامات، الخريطة، المسطرة، القراءة بصوت، التأشير
import { $, $$, esc, uid, db, icon, toast, sheet, ask, settings, seg, bindSeg, clamp, findAll, snippet, normMap, norm, arNum, logReading, emit, copyText } from './util.js';
import { openDoc, getPdfjs } from './doc.js';

let R = null;
const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
const ROT = { // تحويل بين إحداثيات العرض (بعد التدوير) والأصل
  toBase(u, v, r) { return r === 90 ? [v, 1 - u] : r === 180 ? [1 - u, 1 - v] : r === 270 ? [1 - v, u] : [u, v]; },
  toView(x, y, r) { return r === 90 ? [1 - y, x] : r === 180 ? [1 - x, 1 - y] : r === 270 ? [y, 1 - x] : [x, y]; },
};
const STICKERS = [['مهم', '#d32f2f'], ['راجع', '#1565c0'], ['سؤال', '#6a1b9a'], ['ممتاز', '#2e7d32'], ['★', '#f9a825'], ['فكرة', '#ef6c00']];
const COLORS = ['#1f1b4d', '#1565c0', '#d32f2f', '#2e7d32', '#ef6c00', '#6a1b9a'];
const HCOLORS = ['#ffd54f', '#ffab91', '#a5d6a7', '#90caf9', '#ce93d8'];

export async function openReader(id, opts = {}) {
  if (R) closeReader();
  const book = await db.get('books', id);
  if (!book) return toast('الكتاب غير موجود');
  book.view = book.view || {};
  const el = document.createElement('div');
  el.className = 'reader';
  el.innerHTML = `
    <header class="r-top"><button class="ib" data-a="close" aria-label="رجوع">${icon('back')}</button><h1>${esc(book.title)}</h1>
      <span class="ribbon"></span>
      <button class="ib" data-a="bm" aria-label="علامة">${icon('bookmark')}</button>
      <button class="ib" data-a="ruler" aria-label="المسطرة والتمرير">${icon('updown')}</button>
      <button class="ib" data-a="display" aria-label="العرض والقراءة">${icon('palette')}</button>
      <button class="ib" data-a="more" aria-label="المزيد">${icon('dots')}</button></header>
    <div class="r-view"><div class="r-pages"></div></div>
    <div class="warm"></div>
    <div class="r-status"><span class="st-pct"></span><span class="st-pg"></span></div>
    <nav class="r-bottom">
      <button class="ib" data-a="annot" aria-label="التأشير">${icon('pen')}</button>
      <button class="ib" data-a="tts" aria-label="القراءة بصوت">${icon('speaker')}</button>
      <button class="ib" data-a="search" aria-label="البحث">${icon('search')}</button>
      <button class="ib" data-a="aa" aria-label="الخط والتكبير">${icon('aa')}</button>
      <button class="ib" data-a="toc" aria-label="الفهرس والملاحظات">${icon('list')}</button></nav>`;
  document.body.appendChild(el);
  R = { book, el, view: $('.r-view', el), pagesEl: $('.r-pages', el), cur: 0, zoom: 1, crop: {}, sizes: {}, rendered: new Map(), annots: new Map(), undo: [], redo: [], tool: null, search: null, large: false, t0: Date.now(), turned: 0 };
  try { R.doc = await openDoc(book); }
  catch (e) { toast('تعذّر فتح الكتاب'); closeReader(); return; }
  R.texts = await db.get('texts', book.id);
  if (R.doc.kind === 'pdf') {
    const p1 = await R.doc.page(1); const v = p1.getViewport({ scale: 1 }); R.base = { w: v.width, h: v.height, rot: p1.rotate };
  }
  buildVps();
  R.cur = clamp((opts.page || book.page || 1) - 1, 0, R.vps.length - 1);
  book.openedAt = Date.now(); db.put('books', book);
  bindUI();
  applyLook();
  await relayout();
  if (opts.search) runSearch(opts.search, true);
  showChrome();
  R.timer = setInterval(() => { const s = Math.round((Date.now() - R.t0) / 1000); R.t0 = Date.now(); logReading(R.turned, s); R.turned = 0; }, 30000);
  if (book.type === 'pdf' && R.texts && !R.texts.hasText && !book.ocrHinted) { book.ocrHinted = true; db.put('books', book); setTimeout(() => toast('هذا كتاب ممسوح بلا نص. من ⋮ اختر «التعرف على النص» لتبحث فيه وتسمعه.', 5000), 1200); }
}

function closeReader() {
  if (!R) return;
  stopTts(); stopAuto(); clearInterval(R.timer);
  logReading(R.turned, Math.round((Date.now() - R.t0) / 1000));
  R.book.page = R.cur + 1;
  db.put('books', R.book);
  R.el.remove();
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('selectionchange', onSel);
  $('.selpop')?.remove();
  R.ro?.disconnect(); R.io?.disconnect();
  R = null;
  emit('library-changed');
}

/* ---------- الصفحات الافتراضية ---------- */
function buildVps() {
  const n = R.doc.numPages;
  R.vps = [];
  for (let p = 1; p <= n; p++) {
    if (R.doc.kind === 'pdf' && settings.splitSpreads) {
      const halves = R.book.dir === 'ltr' || settings.dir === 'ltr' ? [[0, 0, 0.5, 1], [0.5, 0, 1, 1]] : [[0.5, 0, 1, 1], [0, 0, 0.5, 1]];
      halves.forEach((box) => R.vps.push({ p, box }));
    } else R.vps.push({ p, box: [0, 0, 1, 1] });
  }
}
const rot = () => ((R.book.view.rot || 0) + 360) % 360;
const isPdf = () => R.doc.kind === 'pdf';
const mode = () => (settings.eink && settings.viewMode === 'scroll' ? 'page' : settings.viewMode);
const dirRtl = () => (R.book.view.dir || settings.dir) !== 'ltr';
function pageSize(p) {
  const s = R.sizes[p] || R.base;
  const r = (rot() + (s.rot || 0)) % 180;
  return r ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}
function box(vi) { return R.crop[vi] || R.vps[vi].box; }
function aspect(vi) { const s = pageSize(R.vps[vi].p), b = box(vi); return (s.w * (b[2] - b[0])) / (s.h * (b[3] - b[1])); }

/* ---------- التخطيط ---------- */
async function relayout() {
  if (!R) return;
  const v = R.view, pe = R.pagesEl;
  R.rendered.clear(); R.io?.disconnect();
  pe.innerHTML = '';
  v.classList.toggle('paged', mode() !== 'scroll' && !R.large && isPdf());
  v.classList.toggle('zoomed', R.zoom > 1.01);
  pe.dir = dirRtl() ? 'rtl' : 'ltr';
  if (R.large) return renderLarge();
  if (!isPdf()) return renderEpub();
  const W = v.clientWidth - 16, H = v.clientHeight - 16;
  if (mode() === 'scroll') {
    const w = Math.min(W, 920) * R.zoom;
    pe.innerHTML = R.vps.map((_, i) => `<div class="pg" data-i="${i}" style="width:${w}px;height:${w / aspect(i)}px"><div class="spin">${arNum(i + 1)}</div></div>`).join('');
    R.io = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) drawPage(+e.target.dataset.i, e.target); else releasePage(+e.target.dataset.i, e.target); }), { root: v, rootMargin: '150% 0px' });
    $$('.pg', pe).forEach((p) => R.io.observe(p));
    const target = pe.children[R.cur];
    requestAnimationFrame(() => { v.scrollTop = target.offsetTop - 8; });
  } else {
    const idx = spreadIdx();
    const n = idx.length;
    const els = idx.map((i) => {
      const a = aspect(i);
      const w = Math.min(W / n, H * a) * R.zoom;
      return `<div class="pg" data-i="${i}" style="width:${w}px;height:${w / a}px"><div class="spin">…</div></div>`;
    });
    pe.innerHTML = els.join('');
    $$('.pg', pe).forEach((p) => drawPage(+p.dataset.i, p));
    v.scrollTop = 0; v.scrollLeft = dirRtl() ? v.scrollWidth : 0;
    if (R.zoom > 1.01) requestAnimationFrame(() => { v.scrollTop = (v.scrollHeight - v.clientHeight) / 2; v.scrollLeft = (v.scrollWidth - v.clientWidth) / 2 * (dirRtl() ? -1 : 1); });
  }
  updateStatus();
}
function spreadIdx() {
  if (mode() !== 'spread') return [R.cur];
  const a = R.cur - (R.cur % 2);
  return a + 1 < R.vps.length ? [a, a + 1] : [a];
}

async function drawPage(vi, el) {
  if (R.rendered.get(vi) === el) return;
  R.rendered.set(vi, el);
  const myR = R;
  const v = R.vps[vi];
  try {
    const page = await R.doc.page(v.p);
    if (!R.sizes[v.p]) { const vp = page.getViewport({ scale: 1, rotation: 0 }); R.sizes[v.p] = { w: vp.width, h: vp.height, rot: page.rotate }; }
    if (settings.cropMargins && !R.crop[vi]) {
      R.crop[vi] = await computeCrop(page, v.box);
      const a = aspect(vi), w = parseFloat(el.style.width);
      if (mode() === 'scroll') el.style.height = w / a + 'px';
      else { const W = R.view.clientWidth - 16, H = R.view.clientHeight - 16, n = spreadIdx().length; const nw = Math.min(W / n, H * a) * R.zoom; el.style.width = nw + 'px'; el.style.height = nw / a + 'px'; }
    }
    if (myR !== R || R.rendered.get(vi) !== el) return;
    const rotation = (page.rotate + rot()) % 360;
    const vp1 = page.getViewport({ scale: 1, rotation });
    const b = box(vi);
    const cssW = parseFloat(el.style.width);
    const scale = cssW / (b[2] - b[0]) / vp1.width;
    const vp = page.getViewport({ scale, rotation });
    const inner = document.createElement('div');
    inner.className = 'pg-in';
    inner.style.cssText = `width:${vp.width}px;height:${vp.height}px;left:${-b[0] * vp.width}px;top:${-b[1] * vp.height}px;--scale-factor:${scale}`;
    const c = document.createElement('canvas'); c.className = 'pc';
    let dpr = DPR();
    const maxPx = 16e6; if (vp.width * vp.height * dpr * dpr > maxPx) dpr = Math.sqrt(maxPx / (vp.width * vp.height));
    c.width = Math.floor(vp.width * dpr); c.height = Math.floor(vp.height * dpr);
    applyClarity(c);
    inner.appendChild(c);
    const tl = document.createElement('div'); tl.className = 'textLayer'; inner.appendChild(tl);
    const hl = document.createElement('div'); hl.className = 'hl-layer'; inner.appendChild(hl);
    const ac = document.createElement('canvas'); ac.className = 'ac'; ac.width = Math.floor(vp.width * Math.min(dpr, 2)); ac.height = Math.floor(vp.height * Math.min(dpr, 2)); inner.appendChild(ac);
    inner._vp = vp; inner._vi = vi;
    const task = page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
    el._task = task;
    await task.promise;
    if (myR !== R || R.rendered.get(vi) !== el) return;
    el.innerHTML = '';
    el.appendChild(inner);
    el.insertAdjacentHTML('beforeend', `<span class="pg-num">${arNum(vi + 1)}</span>`);
    try {
      const lib = await getPdfjs();
      const tlr = new lib.TextLayer({ textContentSource: await R.doc.textContent(v.p), container: tl, viewport: vp });
      await tlr.render();
    } catch (e) { console.warn(e); }
    bindDraw(ac, inner);
    await drawAnnots(vi, inner);
    drawSearchHl(vi, inner);
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException') console.warn(e);
  }
}
function releasePage(vi, el) {
  if (R.rendered.get(vi) !== el) return;
  if (Math.abs(vi - R.cur) < 4) return;
  el._task?.cancel?.();
  R.rendered.delete(vi);
  el.innerHTML = `<div class="spin">${arNum(vi + 1)}</div>`;
}
async function computeCrop(page, b) {
  const vp1 = page.getViewport({ scale: 1, rotation: (page.rotate + rot()) % 360 });
  const sc = 220 / vp1.width, vp = page.getViewport({ scale: sc, rotation: (page.rotate + rot()) % 360 });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  await page.render({ canvasContext: x, viewport: vp }).promise;
  const W = c.width, H = c.height, d = x.getImageData(0, 0, W, H).data;
  const X0 = Math.floor(b[0] * W), X1 = Math.ceil(b[2] * W), Y0 = Math.floor(b[1] * H), Y1 = Math.ceil(b[3] * H);
  let minx = X1, maxx = X0, miny = Y1, maxy = Y0;
  for (let y = Y0; y < Y1; y++) for (let xx = X0; xx < X1; xx++) {
    const i = (y * W + xx) * 4;
    if (d[i] + d[i + 1] + d[i + 2] < 600) { if (xx < minx) minx = xx; if (xx > maxx) maxx = xx; if (y < miny) miny = y; if (y > maxy) maxy = y; }
  }
  if (maxx <= minx || maxy <= miny) return b;
  const pad = 6;
  return [Math.max(b[0], (minx - pad) / W), Math.max(b[1], (miny - pad) / H), Math.min(b[2], (maxx + pad) / W), Math.min(b[3], (maxy + pad) / H)];
}
function applyClarity(c) {
  const v = R.book.view;
  const f = [];
  if (v.ink) f.push(`url(#ink${v.ink})`);
  if (v.contrast && v.contrast !== 1) f.push(`contrast(${v.contrast})`);
  if (v.bright && v.bright !== 1) f.push(`brightness(${v.bright})`);
  c.style.filter = f.join(' ');
  if (R.el.classList.contains('t-night')) c.style.filter += ' invert(.92) hue-rotate(180deg) sepia(.25)';
  if (settings.eink) c.style.filter += ' grayscale(1) contrast(1.15)';
}

/* ---------- EPUB ---------- */
async function renderEpub() {
  const ch = await R.doc.chapter(R.cur + 1);
  R.pagesEl.innerHTML = `<article class="epub" dir="auto" style="font-size:${(R.book.view.font || 19) * R.zoom}px">${ch.html}
    <div class="row sp" style="margin-top:40px;font-family:var(--ui)">${R.cur > 0 ? `<button class="btn" data-nav="-1">الفصل السابق</button>` : '<span></span>'}${R.cur < R.vps.length - 1 ? `<button class="btn primary" data-nav="1">الفصل التالي</button>` : ''}</div></article>`;
  R.pagesEl.style.display = 'block';
  R.view.scrollTop = R.epubScroll || 0; R.epubScroll = 0;
  R.pagesEl.onclick = (e) => {
    const n = e.target.closest('[data-nav]'); if (n) { e.stopPropagation(); goTo(R.cur + +n.dataset.nav, false); }
    const a = e.target.closest('a[data-ch]'); if (a) { e.stopPropagation(); goTo(+a.dataset.ch - 1); }
  };
  if (R.search?.q) markText(R.pagesEl.firstElementChild, R.search.q);
  updateStatus();
}

/* ---------- القراءة المكبرة ---------- */
async function vpText(vi) {
  const v = R.vps[vi];
  if (!isPdf()) return (await R.doc.chapter(v.p)).text;
  if (R.texts?.source === 'ocr' && R.texts.pages[v.p - 1] != null && (v.box[2] - v.box[0]) === 1) return R.texts.pages[v.p - 1] || '';
  const { text, items } = await R.doc.pageText(v.p);
  if ((v.box[2] - v.box[0]) === 1) return text || (R.texts?.pages?.[v.p - 1] || '');
  const s = R.sizes[v.p] || R.base;
  return items.filter((x) => { const cx = (x.it.transform[4] + x.it.width / 2) / s.w; return cx >= v.box[0] && cx <= v.box[2]; }).map((x) => x.it.str + (x.it.hasEOL ? '\n' : ' ')).join('');
}
async function renderLarge() {
  R.pagesEl.style.display = 'block';
  const from = Math.max(0, R.cur - 1), to = Math.min(R.vps.length, R.cur + 12);
  let html = '';
  for (let i = from; i < to; i++) {
    const t = (await vpText(i)).replace(/[ \t]+\n/g, '\n').replace(/([^\n.!؟:])\n(?!\n)/g, '$1 ').trim();
    html += `<div class="lp" data-i="${i}"><div class="lp-h">صفحة ${arNum(i + 1)}</div>${t ? splitSentences(t).map((s) => `<span class="ls">${esc(s)}</span>`).join('') : '<span class="muted" style="font-family:var(--ui);font-size:15px">لا نص في هذه الصفحة. استخدم «التعرف على النص» للكتب الممسوحة.</span>'}</div>`;
  }
  if (to < R.vps.length) html += `<div class="row" style="justify-content:center;margin:30px 0;font-family:var(--ui)"><button class="btn" id="lmore">الصفحات التالية</button></div>`;
  R.pagesEl.innerHTML = `<article class="large" dir="auto" style="font-size:${settings.largeFont}px">${html}</article>`;
  const first = R.pagesEl.querySelector(`.lp[data-i="${R.cur}"]`);
  requestAnimationFrame(() => { R.view.scrollTop = first ? first.offsetTop - 10 : 0; });
  $('#lmore', R.pagesEl) && ($('#lmore', R.pagesEl).onclick = (e) => { e.stopPropagation(); R.cur = to - 1; renderLarge(); });
  if (R.search?.q) markText(R.pagesEl.firstElementChild, R.search.q);
  updateStatus();
}
function splitSentences(t) {
  const out = []; const re = /[^.!؟?\n]+[.!؟?]*\s*|\n+/g; let m;
  while ((m = re.exec(t))) out.push(m[0]);
  return out;
}

/* ---------- التنقل ---------- */
function goTo(vi, remember = true) {
  vi = clamp(vi, 0, R.vps.length - 1);
  if (remember && Math.abs(vi - R.cur) > 2) { R.backTo = R.cur; showBack(); }
  const prev = R.cur;
  R.cur = vi;
  if (R.large) { renderLarge(); }
  else if (!isPdf()) { renderEpub(); }
  else if (mode() === 'scroll') { const t = R.pagesEl.children[vi]; if (t) R.view.scrollTop = t.offsetTop - 8; }
  else relayout();
  if (vi > prev) R.turned += vi - prev;
  saveProgress();
}
function step(d) {
  if (R.large || mode() === 'scroll' || !isPdf()) {
    const v = R.view;
    const atEnd = v.scrollTop + v.clientHeight >= v.scrollHeight - 4, atTop = v.scrollTop <= 2;
    if (!isPdf() && !R.large && ((d > 0 && atEnd) || (d < 0 && atTop))) return goTo(R.cur + d, false);
    v.scrollBy({ top: d * v.clientHeight * 0.9, behavior: settings.eink ? 'auto' : 'smooth' });
    return;
  }
  const n = mode() === 'spread' ? 2 : 1;
  const base = mode() === 'spread' ? R.cur - (R.cur % 2) : R.cur;
  const t = base + d * n;
  if (t < 0 || t >= R.vps.length) return;
  goTo(t, false);
}
function saveProgress() {
  const b = R.book;
  b.page = R.cur + 1;
  b.maxPage = Math.max(b.maxPage || 1, b.page);
  if (b.page >= R.vps.length && R.vps.length > 1) b.finished = true;
  clearTimeout(R.saveT); R.saveT = setTimeout(() => db.put('books', b), 400);
  updateStatus();
}
function updateStatus() {
  if (!R) return;
  const n = R.vps.length;
  $('.st-pct', R.el).textContent = `${((R.cur + 1) / n * 100).toFixed(1)}%`;
  $('.st-pg', R.el).textContent = `${isPdf() ? 'ص' : 'فصل'} ${R.cur + 1} / ${n}`;
  $('.ribbon', R.el).classList.toggle('on', (R.book.bookmarks || []).includes(R.cur + 1));
}
function onScroll() {
  if (!R || R.large && !R.pagesEl.querySelector('.lp')) return;
  const v = R.view;
  if (R.large) {
    const mid = v.scrollTop + 40;
    let cur = R.cur;
    for (const lp of $$('.lp', R.pagesEl)) if (lp.offsetTop <= mid) cur = +lp.dataset.i;
    if (cur !== R.cur) { R.cur = cur; saveProgress(); }
    return;
  }
  if (mode() !== 'scroll' || !isPdf()) return;
  const mid = v.scrollTop + v.clientHeight * 0.35;
  const kids = R.pagesEl.children;
  let lo = 0, hi = kids.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (kids[m].offsetTop <= mid) lo = m; else hi = m - 1; }
  if (lo !== R.cur) { if (lo > R.cur) R.turned += lo - R.cur; R.cur = lo; saveProgress(); }
}

/* ---------- المظهر ---------- */
function applyLook() {
  const el = R.el;
  let th = settings.theme;
  const h = new Date().getHours();
  if (settings.autoNight && (h >= 19 || h < 6)) th = 'night';
  el.classList.toggle('t-paper', th === 'paper');
  el.classList.toggle('t-night', th === 'night');
  el.classList.toggle('eink', !!settings.eink);
  $('.warm', el).style.opacity = settings.eink ? 0 : settings.warmth * 0.45;
  $$('canvas.pc', el).forEach(applyClarity);
}

/* ---------- الأدوات الظاهرة والمخفية ---------- */
function showChrome() {
  R.el.classList.remove('hide');
  clearTimeout(R.hideT);
  if (settings.autoHide && !R.tool && !R.tts) R.hideT = setTimeout(() => R && !$('.sheet-wrap') && R.el.classList.add('hide'), 3500);
}
function toggleChrome() { if (R.el.classList.contains('hide')) showChrome(); else { clearTimeout(R.hideT); R.el.classList.add('hide'); } }
function showBack() {
  $('.backpill', R.el)?.remove();
  const b = document.createElement('button');
  b.className = 'backpill';
  b.innerHTML = `${icon('undo')} ارجع إلى حيث كنت (ص ${arNum(R.backTo + 1)})`;
  b.onclick = (e) => { e.stopPropagation(); const t = R.backTo; b.remove(); goTo(t, false); };
  R.el.appendChild(b);
  setTimeout(() => b.remove(), 20000);
}

/* ---------- الإيماءات واللمس ---------- */
function bindUI() {
  const { el, view } = R;
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    e.stopPropagation(); showChrome();
    ({ close: closeReader, bm: toggleBookmark, ruler: rulerMenu, display: displaySheet, more: moreSheet, annot: toggleAnnot, tts: toggleTts, search: searchSheet, aa: aaSheet, toc: tocSheet })[a]?.();
  });
  view.addEventListener('scroll', () => { onScroll(); }, { passive: true });
  const ptrs = new Map();
  let start = null, pinch = null, lastTap = 0, tapT;
  view.addEventListener('pointerdown', (e) => {
    if (R.tool && e.target.classList.contains('ac')) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: R.zoom, s: 1 };
      start = null;
    } else if (ptrs.size === 1) start = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  view.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch.s = Math.hypot(a.x - b.x, a.y - b.y) / pinch.d;
      R.pagesEl.style.transform = `scale(${pinch.s})`; R.pagesEl.style.transformOrigin = 'center top';
    }
  });
  const end = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (pinch) {
      if (ptrs.size === 0) { R.pagesEl.style.transform = ''; setZoom(pinch.z * pinch.s); pinch = null; }
      return;
    }
    if (!start || e.type === 'pointercancel') return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Date.now() - start.t;
    // سحب للتقليب في وضع الصفحة
    if (isPdf() && !R.large && mode() !== 'scroll' && R.zoom <= 1.01 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 700) {
      step((dx > 0) === dirRtl() ? 1 : -1); return;
    }
    if (Math.hypot(dx, dy) > 10 || dt > 450) return;
    if (String(getSelection()).trim()) return;
    if (e.target.closest('button,a[data-ch],input')) return;
    const now = Date.now();
    if (now - lastTap < 300 && isPdf() && !R.large) { clearTimeout(tapT); lastTap = 0; setZoom(R.zoom > 1.2 ? 1 : 2); return; }
    lastTap = now;
    const x = e.clientX, w = view.clientWidth, rect = view.getBoundingClientRect();
    const rx = (x - rect.left) / w;
    clearTimeout(tapT);
    tapT = setTimeout(() => tapZone(rx < 0.3 ? 'left' : rx > 0.7 ? 'right' : 'center'), isPdf() && !R.large ? 260 : 0);
  };
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', end);
  view.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom(R.zoom * (e.deltaY < 0 ? 1.1 : 0.9)); } }, { passive: false });
  document.addEventListener('keydown', onKey);
  document.addEventListener('selectionchange', onSel);
  R.ro = new ResizeObserver(() => { clearTimeout(R.rsT); R.rsT = setTimeout(() => R && relayout(), 200); });
  R.ro.observe(view);
  el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.clientY < 70) showChrome(); });
}
function tapZone(z) {
  if (!R) return;
  const act = z === 'center' ? settings.tapCenter : z === 'right' ? settings.tapRight : settings.tapLeft;
  if (act === 'menu' || (act === 'auto' && z === 'center')) return toggleChrome();
  if (act === 'none') return;
  if (act === 'next') return step(1);
  if (act === 'prev') return step(-1);
  // تلقائي: الكتاب العربي يتقدّم يسارًا
  const next = dirRtl() ? z === 'left' : z === 'right';
  step(next ? 1 : -1);
}
function setZoom(z) {
  z = clamp(z, 0.5, 5);
  if (!isPdf() && !R.large) { R.zoom = clamp(z, 0.7, 2); R.epubScroll = R.view.scrollTop; return renderEpub(); }
  if (R.large) { settings.largeFont = clamp(Math.round(settings.largeFont * z / R.zoom), 18, 64); return renderLarge(); }
  R.zoom = z;
  relayout();
}
function onKey(e) {
  if (!R || e.target.closest('input,textarea') || $('.sheet-wrap')) return;
  const k = e.key;
  if (settings.keyNext && e.code === settings.keyNext) { e.preventDefault(); return step(1); }
  if (settings.keyPrev && e.code === settings.keyPrev) { e.preventDefault(); return step(-1); }
  if (k === 'Escape') { if (R.tool) toggleAnnot(); else closeReader(); }
  else if (k === 'ArrowLeft') step(dirRtl() ? 1 : -1);
  else if (k === 'ArrowRight') step(dirRtl() ? -1 : 1);
  else if (k === 'PageDown' || k === ' ' || (k === 'ArrowDown' && mode() !== 'scroll')) { e.preventDefault(); step(1); }
  else if (k === 'PageUp' || (k === 'ArrowUp' && mode() !== 'scroll')) { e.preventDefault(); step(-1); }
  else if ((e.ctrlKey || e.metaKey) && k === 'f') { e.preventDefault(); searchSheet(); }
  else if (k === 'b' || k === 'B') toggleBookmark();
  else if (k === '+' || k === '=') setZoom(R.zoom * 1.2);
  else if (k === '-') setZoom(R.zoom / 1.2);
  else return;
}

/* ---------- العلامات ---------- */
function toggleBookmark() {
  const b = R.book, p = R.cur + 1;
  b.bookmarks = b.bookmarks || [];
  if (b.bookmarks.includes(p)) { b.bookmarks = b.bookmarks.filter((x) => x !== p); toast('أُزيلت العلامة'); }
  else { b.bookmarks.push(p); b.bookmarks.sort((a, c) => a - c); toast(`علامة على ص ${arNum(p)}`); }
  db.put('books', b); updateStatus();
}

/* ---------- ورقة العرض والقراءة ---------- */
function displaySheet() {
  const yn = (k) => seg(k, [['1', 'نعم'], ['0', 'لا']], settings[k] ? '1' : '0');
  const s = sheet({
    title: 'العرض والقراءة',
    body: `
      <div class="set"><span>طريقة العرض</span>${seg('viewMode', [['scroll', 'تمرير'], ['page', 'صفحة'], ['spread', 'صفحتان']], settings.viewMode)}</div>
      <div class="set"><span>اللون</span>${seg('theme', [['light', 'فاتح'], ['paper', 'ورق'], ['night', 'ليلي']], settings.theme)}</div>
      <div class="set"><span>أدوات التأشير</span>${seg('toolsVisible', [['0', 'مخفية'], ['1', 'ظاهرة دائمًا']], settings.toolsVisible ? '1' : '0')}</div>
      <div class="set col"><span>مكان شريط الأدوات</span>${seg('toolbarPos', [['bottom', 'أسفل'], ['right', 'يمين'], ['left', 'يسار'], ['top', 'أعلى'], ['float', 'عائم']], settings.toolbarPos)}</div>
      <div class="set"><span>ليلي تلقائي من السابعة مساءً</span>${yn('autoNight')}</div>
      <div class="set col"><span>إراحة العين (تقليل الأزرق)</span><input type="range" id="warm" min="0" max="1" step="0.05" value="${settings.warmth}"></div>
      <div class="set"><span>اتجاه الكتاب</span>${seg('dir', [['rtl', 'من اليمين'], ['ltr', 'من اليسار']], R.book.view.dir || settings.dir)}</div>
      ${isPdf() ? `<div class="set"><span>قص الهوامش البيضاء</span>${yn('cropMargins')}</div>
      <div class="set col"><span>قسمة صفحتي المسح (اليمنى أولًا في الكتاب العربي)</span>${yn('splitSpreads')}</div>` : ''}
      <div class="set"><span>وضع الحبر الإلكتروني</span>${yn('eink')}</div>
      <div class="set"><span>إخفاء الأدوات تلقائيًا</span>${yn('autoHide')}</div>
      ${isPdf() ? `<div class="row" style="margin-top:14px"><button class="btn" id="clar">${icon('sun')} وضوح الصفحة</button><button class="btn" id="rotb">${icon('rotate')} تدوير</button><button class="btn" id="flip">${icon('repeat')} قلب الصفحة</button><button class="btn" id="taps">${icon('move')} اللمس وأزرار التقليب</button></div>` : `<div class="row" style="margin-top:14px"><button class="btn" id="taps">${icon('move')} اللمس وأزرار التقليب</button></div>`}`,
  });
  bindSeg(s.el, (k, v) => {
    if (k === 'dir') { R.book.view.dir = v; db.put('books', R.book); buildVps(); relayout(); return; }
    if (['toolsVisible', 'autoNight', 'cropMargins', 'splitSpreads', 'eink', 'autoHide'].includes(k)) settings[k] = v === '1'; else settings[k] = v;
    if (k === 'splitSpreads') { const p = R.vps[R.cur].p; buildVps(); R.crop = {}; R.cur = R.vps.findIndex((x) => x.p === p); }
    if (k === 'cropMargins') R.crop = {};
    if (k === 'toolsVisible' && settings.toolsVisible && !R.tool) toggleAnnot();
    if (k === 'toolbarPos' && R.tool) renderAbar();
    applyLook();
    if (['viewMode', 'cropMargins', 'splitSpreads', 'eink'].includes(k)) relayout();
  });
  s.el.querySelector('#warm').oninput = (e) => { settings.warmth = +e.target.value; applyLook(); };
  s.el.querySelector('#clar') && (s.el.querySelector('#clar').onclick = () => { s.close(); claritySheet(); });
  s.el.querySelector('#rotb') && (s.el.querySelector('#rotb').onclick = () => rotateBy(90));
  s.el.querySelector('#flip') && (s.el.querySelector('#flip').onclick = () => rotateBy(180));
  s.el.querySelector('#taps').onclick = () => { s.close(); tapsSheet(); };
}
function rotateBy(d) { R.book.view.rot = (rot() + d) % 360; R.crop = {}; db.put('books', R.book); relayout(); toast(`التدوير: ${arNum(rot())}°`); }
function claritySheet() {
  const v = R.book.view;
  const s = sheet({
    title: 'وضوح الصفحة',
    body: `<div class="set col"><span>التباين</span><input type="range" id="ct" min="0.6" max="2.5" step="0.05" value="${v.contrast || 1}"></div>
      <div class="set col"><span>ثخانة الحبر</span><input type="range" id="ik" min="0" max="3" step="1" value="${v.ink || 0}"></div>
      <div class="set col"><span>السطوع</span><input type="range" id="br" min="0.6" max="1.5" step="0.05" value="${v.bright || 1}"></div>
      <div class="row sp" style="margin-top:10px"><span class="small muted">للعرض فقط، والملف لا يتغيّر.</span><button class="btn" id="orig">الأصل</button></div>`,
    onClose: () => db.put('books', R.book),
  });
  const upd = () => $$('canvas.pc', R.el).forEach(applyClarity);
  s.el.querySelector('#ct').oninput = (e) => { v.contrast = +e.target.value; upd(); };
  s.el.querySelector('#ik').oninput = (e) => { v.ink = +e.target.value; upd(); };
  s.el.querySelector('#br').oninput = (e) => { v.bright = +e.target.value; upd(); };
  s.el.querySelector('#orig').onclick = () => { v.contrast = 1; v.ink = 0; v.bright = 1; s.el.querySelector('#ct').value = 1; s.el.querySelector('#ik').value = 0; s.el.querySelector('#br').value = 1; upd(); };
}
function tapsSheet() {
  const zone = (k) => seg(k, [['auto', 'تلقائي'], ['next', 'التالية'], ['prev', 'السابقة'], ['menu', 'القائمة'], ['none', 'لا شيء']], settings[k]);
  const s = sheet({
    title: 'اللمس وأزرار التقليب',
    body: `<div class="sec-t">مناطق اللمس</div>
      <div class="set col"><span>يمين الشاشة</span>${zone('tapRight')}</div>
      <div class="set"><span>وسط الشاشة</span>${seg('tapCenter', [['next', 'التالية'], ['prev', 'السابقة'], ['menu', 'القائمة'], ['none', 'لا شيء']], settings.tapCenter)}</div>
      <div class="set col"><span>يسار الشاشة</span>${zone('tapLeft')}</div>
      <p class="small muted">«تلقائي» يقلب الجانبان فيه حسب اتجاه الكتاب. وإذا غيّرت المناطق يبقى لمس أعلى الشاشة يُظهر القائمة. قرّب إصبعين أو المس مرتين للتكبير.</p>
      <div class="sec-t">أزرار التقليب (بلوتوث أو لوحة مفاتيح)</div>
      <p class="small muted">الأسهم و PageUp/PageDown والمسافة تعمل دون إعداد. إن كان لجهازك أزرار أخرى فسجّلها هنا.</p>
      <div class="set"><span>زر الصفحة التالية</span><button class="btn" data-rec="keyNext">${settings.keyNext ? esc(settings.keyNext) : 'سجّل زرًا'}</button></div>
      <div class="set"><span>زر الصفحة السابقة</span><button class="btn" data-rec="keyPrev">${settings.keyPrev ? esc(settings.keyPrev) : 'سجّل زرًا'}</button></div>
      <div class="row end" style="margin-top:12px"><button class="btn" id="reset">استعادة الافتراضي</button></div>`,
  });
  bindSeg(s.el, (k, v) => { settings[k] = v; });
  s.el.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = () => {
    b.textContent = 'اضغط الزر الآن…';
    const h = (e) => { e.preventDefault(); e.stopPropagation(); settings[b.dataset.rec] = e.code; b.textContent = e.code; document.removeEventListener('keydown', h, true); };
    document.addEventListener('keydown', h, true);
  }));
  s.el.querySelector('#reset').onclick = () => { Object.assign(settings, { tapRight: 'auto', tapCenter: 'menu', tapLeft: 'auto', keyNext: '', keyPrev: '' }); s.close(); tapsSheet(); };
}

/* ---------- الخط والتكبير ---------- */
function aaSheet() {
  const s = sheet({
    title: 'الخط والتكبير',
    body: `${isPdf() ? `<div class="set"><span>التكبير ${arNum(Math.round(R.zoom * 100))}٪</span><div class="row"><button class="btn" id="zo">${icon('minus')}</button><button class="btn" id="zf">ملء العرض</button><button class="btn" id="zi">${icon('plus')}</button></div></div>
      <div class="set col"><span>القراءة المكبّرة: يعيد ترتيب نص الصفحة بخط كبير يناسب شاشتك</span>${seg('large', [['1', 'تشغيل'], ['0', 'إيقاف']], R.large ? '1' : '0')}</div>` : ''}
      <div class="set col"><span>حجم الخط ${isPdf() ? 'في القراءة المكبّرة' : ''}</span><input type="range" id="fs" min="14" max="64" step="1" value="${isPdf() ? settings.largeFont : (R.book.view.font || 19)}"></div>`,
  });
  bindSeg(s.el, (k, v) => { if (k === 'large') { R.large = v === '1'; R.pagesEl.style.display = ''; relayout(); } });
  const zl = s.el.querySelector('.set span');
  s.el.querySelector('#zo')?.addEventListener('click', () => { setZoom(R.zoom / 1.2); zl.textContent = `التكبير ${arNum(Math.round(R.zoom * 100))}٪`; });
  s.el.querySelector('#zi')?.addEventListener('click', () => { setZoom(R.zoom * 1.2); zl.textContent = `التكبير ${arNum(Math.round(R.zoom * 100))}٪`; });
  s.el.querySelector('#zf')?.addEventListener('click', () => { setZoom(1); zl.textContent = 'التكبير ١٠٠٪'; });
  s.el.querySelector('#fs').oninput = (e) => {
    const v = +e.target.value;
    if (isPdf()) { settings.largeFont = v; const a = $('.large', R.el); if (a) a.style.fontSize = v + 'px'; }
    else { R.book.view.font = v; db.put('books', R.book); const a = $('.epub', R.el); if (a) a.style.fontSize = v * R.zoom + 'px'; }
  };
}

/* ---------- المزيد ---------- */
function moreSheet() {
  const s = sheet({
    title: R.book.title,
    body: `<div class="list">
      <button class="btn" data-m="map">${icon('map')} خريطة الكتاب</button>
      <button class="btn" data-m="par">${icon('columns')} قراءة متوازية مع كتاب آخر</button>
      ${isPdf() ? `<button class="btn" data-m="ocr">${icon('ocr')} التعرف على نص الكتاب</button>
      <button class="btn" data-m="large">${icon('zoomin')} ${R.large ? 'العودة إلى الصفحة الأصلية' : 'القراءة المكبّرة'}</button>
      <button class="btn" data-m="clar">${icon('sun')} وضوح الصفحة</button>` : ''}
      <button class="btn" data-m="note">${icon('note')} ملاحظة على هذه الصفحة</button>
      <button class="btn" data-m="vocab">${icon('word')} مفرداتي</button>
      <button class="btn" data-m="exp">${icon('share')} تصدير ملاحظات الكتاب نصًا</button></div>
      <p class="small muted" style="margin-top:12px">${esc(R.book.author || '')} · ${R.vps.length} ${isPdf() ? 'صفحة' : 'فصل'} · ${(R.book.size / 1048576).toFixed(1)} م.ب</p>`,
  });
  s.el.onclick = async (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
    s.close();
    if (m === 'map') mapSheet();
    if (m === 'par') (await import('./parallel.js')).pickParallel(R.book.id, R.cur + 1);
    if (m === 'ocr') (await import('./ocr.js')).openOcr(R.book, R.cur + 1, async () => { R.texts = await db.get('texts', R.book.id); });
    if (m === 'large') { R.large = !R.large; R.pagesEl.style.display = ''; relayout(); }
    if (m === 'clar') claritySheet();
    if (m === 'note') addNote('');
    if (m === 'vocab') (await import('./vocab.js')).openVocabSheet();
    if (m === 'exp') exportNotes();
  };
}
async function exportNotes() {
  const notes = (await db.all('notes')).filter((n) => n.bookId === R.book.id).sort((a, b) => a.page - b.page);
  if (!notes.length) return toast('لا ملاحظات في هذا الكتاب بعد');
  const t = `${R.book.title}${R.book.author ? ' — ' + R.book.author : ''}\n\n` + notes.map((n) => `ص ${n.page}: ${n.quote ? `«${n.quote}» ` : ''}${n.text || ''}`).join('\n\n');
  const s = sheet({ title: 'ملاحظات الكتاب', body: `<textarea rows="12" readonly>${esc(t)}</textarea><div class="row end" style="margin-top:10px"><button class="btn primary" id="cp">${icon('copy')} نسخ</button></div>` });
  s.el.querySelector('#cp').onclick = () => copyText(t);
}

/* ---------- الفهرس والملاحظات ---------- */
async function tocSheet(tab = 'toc') {
  const s = sheet({ title: 'الفهرس والملاحظات', full: true, body: `<div class="tabs">${[['notes', 'ملاحظاتي'], ['toc', 'الفهرس'], ['pages', 'الصفحات'], ['bm', 'العلامات']].map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="tc"></div>` });
  const box = s.el.querySelector('#tc');
  const show = async (t) => {
    s.el.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'toc') {
      const ol = R.outline || (R.outline = await R.doc.outline());
      box.innerHTML = ol.length ? `<div class="toc">${ol.map((o) => `<a data-go="${o.page || ''}" style="padding-inline-start:${o.depth * 18}px">${esc(o.title)}${o.page ? `<small>${arNum(o.page)}</small>` : ''}</a>`).join('')}</div>` : '<p class="muted">لا فهرس مضمّن في هذا الملف. استخدم «الصفحات» أو العلامات.</p>';
    } else if (t === 'bm') {
      const bms = R.book.bookmarks || [];
      box.innerHTML = bms.length ? `<div class="toc">${bms.map((p) => `<a data-go="${p}">${icon('bookmark')} ${isPdf() ? 'صفحة' : 'فصل'} ${arNum(p)}</a>`).join('')}</div>` : `<p class="muted">لا علامات بعد. اضغط ${icon('bookmark')} أعلى الشاشة لتضع علامة.</p>`;
    } else if (t === 'notes') {
      const notes = (await db.all('notes')).filter((n) => n.bookId === R.book.id).sort((a, b) => a.page - b.page);
      box.innerHTML = `<div class="row" style="margin-bottom:12px"><button class="btn sm" id="nn">${icon('plus')} ملاحظة على الصفحة الحالية</button></div><div class="list">${notes.map((n) => `<div class="item" data-go="${n.page}"><small>ص ${arNum(n.page)}</small>${n.quote ? `<p style="border-inline-start:3px solid ${n.color || 'var(--acc)'};padding-inline-start:8px;font-family:Amiri,serif">${esc(n.quote)}</p>` : ''}${n.text ? `<p>${esc(n.text)}</p>` : ''}</div>`).join('') || '<p class="muted">ظلّل نصًا أو أضف ملاحظة لتظهر هنا.</p>'}</div>`;
      box.querySelector('#nn').onclick = () => { s.close(); addNote(''); };
    } else {
      box.innerHTML = `<form class="row" id="jf" style="flex-wrap:nowrap;margin-bottom:14px"><input type="number" min="1" max="${R.vps.length}" placeholder="رقم ${isPdf() ? 'الصفحة' : 'الفصل'}" id="jp"><button class="btn primary">اذهب</button></form>${await mapHtml()}`;
      box.querySelector('#jf').onsubmit = (e) => { e.preventDefault(); const v = +box.querySelector('#jp').value; if (v) { s.close(); goTo(v - 1); } };
      const c = box.querySelector('.cur'); c && setTimeout(() => c.scrollIntoView({ block: 'center' }), 50);
    }
    box.querySelectorAll('[data-go]').forEach((a) => a.dataset.go && (a.onclick = () => { s.close(); goTo(+a.dataset.go - 1); }));
  };
  s.el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); b && show(b.dataset.t); };
  show(tab);
}
async function mapHtml() {
  const [notes, annots] = await Promise.all([db.all('notes'), db.all('annots')]);
  const marked = new Set(notes.filter((n) => n.bookId === R.book.id).map((n) => n.page));
  for (const a of annots) if (a.bookId === R.book.id && (a.items?.length || a.hl?.length)) R.vps.forEach((v, i) => v.p === a.p && marked.add(i + 1));
  const bms = new Set(R.book.bookmarks || []);
  const mx = R.book.maxPage || 1;
  return `<div class="mapgrid">${R.vps.map((_, i) => { const p = i + 1; return `<button data-go="${p}" class="${p === R.cur + 1 ? 'cur' : ''} ${p > mx ? 'unread' : ''}" aria-label="صفحة ${p}">${bms.has(p) ? '<span class="bm"></span>' : ''}${p}${marked.has(p) ? '<span class="dot"></span>' : ''}</button>`; }).join('')}</div>`;
}
async function mapSheet() {
  const s = sheet({ title: 'خريطة الكتاب', full: true, body: `<p class="small muted">المظلّل قرأته، والعلامة الزرقاء علاماتك، والنقطة الصفراء تأشير أو ملاحظة، والإطار الأحمر موضعك الآن.</p>${await mapHtml()}` });
  s.el.querySelectorAll('[data-go]').forEach((a) => (a.onclick = () => { s.close(); goTo(+a.dataset.go - 1); }));
  const c = s.el.querySelector('.cur'); c && setTimeout(() => c.scrollIntoView({ block: 'center' }), 60);
}

/* ---------- البحث داخل الكتاب ---------- */
function searchSheet() {
  const s = sheet({ title: 'البحث في الكتاب', full: true, body: `<form class="row" id="sf" style="flex-wrap:nowrap"><input id="sq" type="search" placeholder="اكتب كلمة…" value="${esc(R.search?.q || '')}" style="flex:1"><button class="btn primary">بحث</button></form><p class="small muted">لا يفرّق البحث بين الهمزات والتشكيل والتاء المربوطة.</p><div id="sr" class="res-g"></div>` });
  const out = s.el.querySelector('#sr');
  const list = () => {
    const rs = R.search?.results || [];
    out.innerHTML = rs.length ? `<p class="small muted">${arNum(rs.length)} نتيجة</p>` + rs.slice(0, 300).map((r, i) => `<div class="res" data-i="${i}"><small>${isPdf() ? 'صفحة' : 'فصل'} ${arNum(r.vi + 1)}</small><p>${r.snip}</p></div>`).join('') : (R.search ? '<p class="muted">لا نتائج.' + (R.texts && !R.texts.hasText && isPdf() ? ' هذا كتاب ممسوح: شغّل «التعرف على النص» أولًا.' : '') + '</p>' : '');
    out.querySelectorAll('[data-i]').forEach((el) => (el.onclick = () => { s.close(); R.search.idx = +el.dataset.i; goToResult(); }));
  };
  s.el.querySelector('#sf').onsubmit = async (e) => { e.preventDefault(); out.innerHTML = '<p class="muted">يبحث…</p>'; await runSearch(s.el.querySelector('#sq').value, false); list(); };
  setTimeout(() => s.el.querySelector('#sq').focus(), 60);
  list();
}
async function runSearch(q, jump) {
  q = q.trim();
  if (!q) return clearSearch();
  const results = [];
  const pagesDone = new Set();
  for (let i = 0; i < R.vps.length; i++) {
    const p = R.vps[i].p;
    let t;
    if (R.vps[i].box[2] - R.vps[i].box[0] < 1) t = await vpText(i);
    else { if (pagesDone.has(p)) continue; pagesDone.add(p); t = R.texts?.pages?.[p - 1] ?? (await R.doc.pageText(p)).text; }
    for (const m of findAll(t, q)) results.push({ vi: i, snip: snippet(t, m.start, m.end, 45) });
  }
  R.search = { q, results, idx: 0 };
  if (jump && results.length) { const near = results.findIndex((r) => r.vi >= R.cur); R.search.idx = near < 0 ? 0 : near; goToResult(); }
  refreshHl();
  searchBar();
}
function goToResult() {
  const r = R.search.results[R.search.idx]; if (!r) return;
  if (r.vi !== R.cur || mode() === 'scroll') goTo(r.vi);
  refreshHl(); searchBar();
}
function searchBar() {
  $('.srchbar', R.el)?.remove(); $('.clearpill', R.el)?.remove();
  if (!R.search) return;
  const n = R.search.results.length;
  const bar = document.createElement('div'); bar.className = 'srchbar';
  bar.innerHTML = `<button class="ib" data-s="-1" aria-label="السابق">${icon('back')}</button><span class="small">${n ? `${arNum(R.search.idx + 1)} / ${arNum(n)}` : 'لا نتائج'}</span><button class="ib" data-s="1" aria-label="التالي">${icon('fwd')}</button>`;
  bar.onclick = (e) => { e.stopPropagation(); const d = e.target.closest('[data-s]'); if (!d || !n) return; R.search.idx = (R.search.idx + +d.dataset.s + n) % n; goToResult(); };
  const cl = document.createElement('button'); cl.className = 'clearpill'; cl.textContent = 'إزالة تلوين البحث';
  cl.onclick = (e) => { e.stopPropagation(); clearSearch(); };
  R.el.append(bar, cl);
}
function clearSearch() { R.search = null; $('.srchbar', R.el)?.remove(); $('.clearpill', R.el)?.remove(); refreshHl(); if (!isPdf() || R.large) $$('mark.sm', R.el).forEach((m) => m.replaceWith(...m.childNodes)); }
function refreshHl() {
  for (const [vi, el] of R.rendered) { const inner = $('.pg-in', el); inner && drawSearchHl(vi, inner); }
  if ((!isPdf() || R.large) && R.search?.q) { const root = R.pagesEl.firstElementChild; if (root) { $$('mark.sm', root).forEach((m) => m.replaceWith(...m.childNodes)); markText(root, R.search.q); } }
}
async function drawSearchHl(vi, inner) {
  const layer = $('.hl-layer', inner); if (!layer) return;
  const vp = inner._vp; const v = R.vps[vi];
  let html = '';
  // التظليل المحفوظ
  const a = await getAnnot(v.p);
  for (const h of a.hl || []) for (const r of h.rects) {
    const [x0, y0] = ROT.toView(r[0], r[1], rot()), [x1, y1] = ROT.toView(r[0] + r[2], r[1] + r[3], rot());
    html += `<i style="left:${Math.min(x0, x1) * 100}%;top:${Math.min(y0, y1) * 100}%;width:${Math.abs(x1 - x0) * 100}%;height:${Math.abs(y1 - y0) * 100}%;background:${h.color}99"></i>`;
  }
  if (R.search?.q) {
    const { items } = await R.doc.pageText(v.p);
    const lib = await getPdfjs();
    const { text } = await R.doc.pageText(v.p);
    const cur = R.search.results[R.search.idx];
    for (const m of findAll(text, R.search.q)) {
      for (const it of items) {
        if (it.end <= m.start || it.start >= m.end) continue;
        const tx = lib.Util.transform(vp.transform, it.it.transform);
        const fh = Math.hypot(tx[2], tx[3]), w = it.it.width * vp.scale;
        const len = Math.max(1, it.end - it.start);
        const a0 = (Math.max(m.start, it.start) - it.start) / len, a1 = (Math.min(m.end, it.end) - it.start) / len;
        const rtl = it.it.dir === 'rtl' || /[؀-ۿ]/.test(it.it.str);
        const left = rtl ? tx[4] + w * (1 - a1) : tx[4] + w * a0;
        html += `<i class="s ${cur && cur.vi === vi ? 'cur' : ''}" style="left:${left / vp.width * 100}%;top:${(tx[5] - fh) / vp.height * 100}%;width:${(a1 - a0) * w / vp.width * 100}%;height:${fh * 1.15 / vp.height * 100}%"></i>`;
      }
    }
  }
  layer.innerHTML = html;
}
function markText(root, q) {
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
  let first = null;
  for (const n of nodes) {
    const ms = findAll(n.nodeValue, q); if (!ms.length) continue;
    const frag = document.createDocumentFragment(); let last = 0;
    for (const m of ms) { frag.append(n.nodeValue.slice(last, m.start)); const mk = document.createElement('mark'); mk.className = 'sm'; mk.textContent = n.nodeValue.slice(m.start, m.end); frag.append(mk); first = first || mk; last = m.end; }
    frag.append(n.nodeValue.slice(last)); n.replaceWith(frag);
  }
  if (first && !isPdf()) setTimeout(() => first.scrollIntoView({ block: 'center' }), 50);
}

/* ---------- التحديد: تظليل، ملاحظة، اقتباس، مفردة ---------- */
function onSel() {
  if (!R) return;
  clearTimeout(R.selT);
  R.selT = setTimeout(() => {
    const sel = getSelection();
    const txt = String(sel).trim();
    $('.selpop')?.remove();
    if (!txt || !sel.rangeCount || !R.el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const pop = document.createElement('div'); pop.className = 'selpop';
    const inPdf = !!sel.anchorNode.parentElement?.closest('.textLayer');
    pop.innerHTML = `${inPdf ? `<button data-s="hl">${icon('highlighter')}ظلّل</button>` : ''}<button data-s="note">${icon('note')}ملاحظة</button><button data-s="quote">${icon('quote')}اقتباس</button><button data-s="word">${icon('word')}مفردة</button><button data-s="copy">${icon('copy')}نسخ</button><button data-s="tts">${icon('speaker')}اسمع</button>`;
    pop.style.left = clamp(rect.left + rect.width / 2, 150, innerWidth - 150) + 'px';
    pop.style.top = Math.max(70, rect.top) + 'px';
    document.body.appendChild(pop);
    pop.onpointerdown = (e) => e.preventDefault();
    pop.onclick = async (e) => {
      const a = e.target.closest('[data-s]')?.dataset.s; if (!a) return;
      pop.remove();
      const page = R.cur + 1;
      if (a === 'hl') await addHighlight(range, txt, HCOLORS[0]);
      if (a === 'note') addNote(txt, inPdf ? range : null);
      if (a === 'quote') (await import('./quote.js')).openQuote({ text: txt, book: R.book, page: pageOfRange(range) || page });
      if (a === 'word') (await import('./vocab.js')).addWord({ word: txt.split(/\s+/).slice(0, 4).join(' '), bookId: R.book.id, bookTitle: R.book.title, page: pageOfRange(range) || page });
      if (a === 'copy') copyText(`«${txt}»\n— ${R.book.title}، ص ${pageOfRange(range) || page}`);
      if (a === 'tts') speakText(txt);
      getSelection().removeAllRanges();
    };
  }, 350);
}
function pageOfRange(range) {
  const pg = range.startContainer.parentElement?.closest('.pg,.lp');
  return pg ? +pg.dataset.i + 1 : null;
}
async function addHighlight(range, text, color) {
  const inner = range.startContainer.parentElement.closest('.pg-in'); if (!inner) return;
  const vi = inner._vi, v = R.vps[vi], ir = inner.getBoundingClientRect();
  const rects = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1 || r.height < 1) continue;
    const u0 = (r.left - ir.left) / ir.width, v0 = (r.top - ir.top) / ir.height, u1 = (r.right - ir.left) / ir.width, v1 = (r.bottom - ir.top) / ir.height;
    const [x0, y0] = ROT.toBase(u0, v0, rot()), [x1, y1] = ROT.toBase(u1, v1, rot());
    rects.push([Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)]);
  }
  if (!rects.length) return;
  const a = await getAnnot(v.p);
  const before = JSON.stringify(a);
  const hid = uid();
  a.hl = a.hl || []; a.hl.push({ id: hid, color, rects, text });
  await saveAnnot(a, before);
  await db.put('notes', { id: uid(), bookId: R.book.id, page: vi + 1, vpage: v.p, hlId: hid, quote: text, text: '', color, kind: 'hl', createdAt: Date.now() });
  drawSearchHl(vi, inner);
  toast('ظُلّل النص وحُفظ في دفترك');
}
async function addNote(quote, range) {
  const t = await ask(quote ? 'ملاحظة على النص' : `ملاحظة على ص ${arNum(R.cur + 1)}`, { multiline: true, placeholder: 'اكتب ملاحظتك…' });
  if (t == null) return;
  const page = (range && pageOfRange(range)) || R.cur + 1;
  if (range) {
    await addHighlight(range, quote, HCOLORS[3]);
    const ns = (await db.all('notes')).filter((n) => n.bookId === R.book.id && n.quote === quote).sort((a, b) => b.createdAt - a.createdAt);
    if (ns[0]) { ns[0].text = t; ns[0].kind = 'note'; await db.put('notes', ns[0]); }
  } else await db.put('notes', { id: uid(), bookId: R.book.id, page, quote, text: t, kind: 'note', createdAt: Date.now() });
  toast('حُفظت الملاحظة');
}

/* ---------- التأشير ---------- */
async function getAnnot(p) {
  if (!R.annots.has(p)) R.annots.set(p, (await db.get('annots', `${R.book.id}|${p}`)) || { id: `${R.book.id}|${p}`, bookId: R.book.id, p, items: [], hl: [] });
  return R.annots.get(p);
}
async function saveAnnot(a, before) {
  await db.put('annots', a);
  if (before != null) { R.undo.push({ p: a.p, before, after: JSON.stringify(a) }); R.redo = []; }
}
function toggleAnnot() {
  if (!isPdf()) return toast('التأشير بالقلم متاح لملفات PDF. في EPUB ظلّل النص لتضيف ملاحظة أو اقتباسًا.');
  if (R.large) { R.large = false; relayout(); }
  if (R.tool) { R.tool = null; R.el.classList.remove('drawing'); $('.abar', R.el)?.remove(); $('.apop', R.el)?.remove(); showChrome(); return; }
  R.tool = 'pen'; R.pen = R.pen || { c: COLORS[2], w: 0.004 }; R.hi = R.hi || { c: HCOLORS[0], w: 0.022 }; R.stk = R.stk || STICKERS[0];
  R.el.classList.add('drawing');
  R.el.classList.remove('hide'); clearTimeout(R.hideT);
  renderAbar();
}
function renderAbar() {
  $('.abar', R.el)?.remove();
  const bar = document.createElement('div');
  const pos = settings.toolbarPos === 'float' ? 'bottom' : settings.toolbarPos;
  bar.className = `abar pos-${pos}`;
  const t = (n, ic, l) => `<button class="ib ${R.tool === n ? 'on' : ''}" data-t="${n}" aria-label="${l}">${icon(ic)}</button>`;
  bar.innerHTML = `<button class="ib grip" aria-label="اسحب">${icon('grip')}</button>
    <button class="ib" data-t="done" aria-label="تم">${icon('check')}</button>
    <button class="ib ${R.el.classList.contains('annots-off') ? '' : 'on'}" data-t="eye" aria-label="إظهار التأشير" style="${R.el.classList.contains('annots-off') ? '' : 'background:transparent;color:#fff'}">${icon('eye')}</button><span class="sep"></span>
    ${t('sig', 'sign', 'التوقيع')}${t('pen', 'pen', 'القلم')}${t('hi', 'highlighter', 'التظليل')}${t('st', 'sticker', 'ملصق')}${t('er', 'eraser', 'الممحاة')}<span class="sep"></span>
    <button class="ib" data-t="undo" aria-label="تراجع">${icon('undo')}</button><button class="ib" data-t="redo" aria-label="إعادة">${icon('redo')}</button>`;
  R.el.appendChild(bar);
  if (settings.toolbarPos === 'float' && R.abarXY) { bar.style.left = R.abarXY[0] + 'px'; bar.style.top = R.abarXY[1] + 'px'; bar.style.bottom = 'auto'; bar.style.transform = 'none'; }
  bar.onclick = (e) => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    e.stopPropagation();
    const k = b.dataset.t;
    if (k === 'done') return toggleAnnot();
    if (k === 'eye') { R.el.classList.toggle('annots-off'); return renderAbar(); }
    if (k === 'undo' || k === 'redo') return undoRedo(k);
    if (k === 'sig' && !R.sig) return signaturePad();
    if (R.tool === k && ['pen', 'hi', 'st', 'sig'].includes(k)) return toolPop(k);
    R.tool = k; $('.apop', R.el)?.remove(); renderAbar();
  };
  // سحب الشريط العائم
  const g = $('.grip', bar);
  g.onpointerdown = (e) => {
    e.preventDefault(); g.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    const mv = (ev) => { settings.toolbarPos = 'float'; bar.className = 'abar pos-bottom'; bar.style.transform = 'none'; bar.style.bottom = 'auto'; R.abarXY = [clamp(ev.clientX - ox, 0, innerWidth - 60), clamp(ev.clientY - oy, 0, innerHeight - 60)]; bar.style.left = R.abarXY[0] + 'px'; bar.style.top = R.abarXY[1] + 'px'; };
    g.onpointermove = mv; g.onpointerup = () => { g.onpointermove = null; };
  };
}
function toolPop(k) {
  $('.apop', R.el)?.remove();
  const p = document.createElement('div'); p.className = 'apop';
  if (k === 'pen' || k === 'hi') {
    const st = k === 'pen' ? R.pen : R.hi, cols = k === 'pen' ? COLORS : HCOLORS;
    p.innerHTML = `<div class="swatches">${cols.map((c) => `<button class="sw ${st.c === c ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="لون"></button>`).join('')}</div>
      <label class="small">السُّمك<input type="range" min="${k === 'pen' ? 0.0015 : 0.01}" max="${k === 'pen' ? 0.012 : 0.04}" step="0.0005" value="${st.w}"></label>`;
    p.onclick = (e) => { const c = e.target.closest('[data-c]'); if (c) { st.c = c.dataset.c; p.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x === c)); } };
    p.querySelector('input').oninput = (e) => (st.w = +e.target.value);
  } else if (k === 'st') {
    p.innerHTML = `<div class="swatches">${STICKERS.map(([l, c], i) => `<button class="stk" data-i="${i}" style="color:${c}">${l}</button>`).join('')}</div><span class="small muted">اختر ملصقًا ثم المس الصفحة لتضعه.</span>`;
    p.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { R.stk = STICKERS[+b.dataset.i]; p.remove(); } };
  } else if (k === 'sig') {
    p.innerHTML = `<span class="small muted">المس الصفحة لتضع توقيعك.</span><button class="btn sm">ارسم توقيعًا جديدًا</button>`;
    p.querySelector('button').onclick = () => { p.remove(); signaturePad(); };
  }
  R.el.appendChild(p);
}
function signaturePad() {
  const s = sheet({ title: 'توقيعك', body: `<canvas id="sigc" width="600" height="240" style="width:100%;background:#fff;border:1px dashed var(--line);border-radius:12px;touch-action:none"></canvas><div class="row sp" style="margin-top:10px"><button class="btn" id="sclr">امسح</button><button class="btn primary" id="sok">احفظ التوقيع</button></div>` });
  const c = s.el.querySelector('#sigc'), x = c.getContext('2d');
  x.lineWidth = 4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1f1b4d';
  const strokes = []; let cur = null;
  const pt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); cur = [pt(e)]; strokes.push(cur); };
  c.onpointermove = (e) => { if (!cur) return; const p = pt(e), l = cur[cur.length - 1]; cur.push(p); x.beginPath(); x.moveTo(l[0] * 600, l[1] * 240); x.lineTo(p[0] * 600, p[1] * 240); x.stroke(); };
  c.onpointerup = () => (cur = null);
  s.el.querySelector('#sclr').onclick = () => { strokes.length = 0; x.clearRect(0, 0, 600, 240); };
  s.el.querySelector('#sok').onclick = () => {
    if (!strokes.length) return;
    R.sig = strokes; try { localStorage.setItem('qimatr-sig', JSON.stringify(strokes)); } catch {}
    R.tool = 'sig'; s.close(); renderAbar(); toast('المس الصفحة لتضع التوقيع');
  };
}
function bindDraw(ac, inner) {
  let cur = null, vi = inner._vi;
  const pt = (e) => { const r = ac.getBoundingClientRect(); return ROT.toBase((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, rot()); };
  ac.onpointerdown = async (e) => {
    if (!R.tool) return;
    e.preventDefault(); e.stopPropagation();
    ac.setPointerCapture(e.pointerId);
    $('.apop', R.el)?.remove();
    const p = pt(e), a = await getAnnot(R.vps[vi].p);
    if (R.tool === 'pen' || R.tool === 'hi') { cur = { t: R.tool, c: (R.tool === 'pen' ? R.pen : R.hi).c, w: (R.tool === 'pen' ? R.pen : R.hi).w, pts: [p], before: JSON.stringify(a) }; }
    else if (R.tool === 'er') { cur = { t: 'er', before: JSON.stringify(a), changed: false }; erase(a, p, cur); }
    else if (R.tool === 'st') { const before = JSON.stringify(a); a.items.push({ t: 'st', x: p[0], y: p[1], l: R.stk[0], c: R.stk[1] }); await saveAnnot(a, before); drawAnnots(vi, inner); }
    else if (R.tool === 'sig') { if (!R.sig) { try { R.sig = JSON.parse(localStorage.getItem('qimatr-sig')); } catch {} } if (!R.sig) return signaturePad(); const before = JSON.stringify(a); a.items.push({ t: 'sig', x: p[0] - 0.15, y: p[1] - 0.04, w: 0.3, s: R.sig }); await saveAnnot(a, before); drawAnnots(vi, inner); }
  };
  ac.onpointermove = async (e) => {
    if (!cur) return;
    const p = pt(e);
    if (cur.t === 'er') { erase(await getAnnot(R.vps[vi].p), p, cur); return; }
    cur.pts.push(p);
    const x = ac.getContext('2d'); const W = ac.width, H = ac.height;
    const l = cur.pts[cur.pts.length - 2];
    x.save(); x.globalAlpha = cur.t === 'hi' ? 0.35 : 1; x.strokeStyle = cur.c; x.lineCap = cur.t === 'hi' ? 'butt' : 'round'; x.lineJoin = 'round'; x.lineWidth = cur.w * (rot() % 180 ? H : W);
    const [a0, b0] = ROT.toView(l[0], l[1], rot()), [a1, b1] = ROT.toView(p[0], p[1], rot());
    x.beginPath(); x.moveTo(a0 * W, b0 * H); x.lineTo(a1 * W, b1 * H); x.stroke(); x.restore();
  };
  ac.onpointerup = async () => {
    if (!cur) return;
    const c = cur; cur = null;
    const a = await getAnnot(R.vps[vi].p);
    if (c.t === 'er') { if (c.changed) await saveAnnot(a, c.before); return; }
    if (c.pts.length > 1) { a.items.push({ t: c.t, c: c.c, w: c.w, pts: c.pts.map(([u, v]) => [+u.toFixed(4), +v.toFixed(4)]) }); await saveAnnot(a, c.before); }
    drawAnnots(vi, inner);
  };
}
function erase(a, p, cur) {
  const d2 = 0.02 * 0.02;
  const near = (x, y) => (x - p[0]) ** 2 + (y - p[1]) ** 2 < d2;
  const n0 = a.items.length + (a.hl?.length || 0);
  a.items = a.items.filter((it) => {
    if (it.pts) return !it.pts.some(([x, y]) => near(x, y));
    if (it.t === 'st') return !near(it.x, it.y) && !((p[0] - it.x) ** 2 + (p[1] - it.y) ** 2 < 0.0012);
    if (it.t === 'sig') return !(p[0] > it.x && p[0] < it.x + it.w && p[1] > it.y && p[1] < it.y + it.w * 0.4);
    return true;
  });
  a.hl = (a.hl || []).filter((h) => !h.rects.some((r) => p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] - 0.005 && p[1] <= r[1] + r[3] + 0.005));
  if (a.items.length + a.hl.length !== n0) {
    cur.changed = true;
    for (const [vi, el] of R.rendered) if (R.vps[vi].p === a.p) { const inner = $('.pg-in', el); if (inner) { drawAnnots(vi, inner); drawSearchHl(vi, inner); } }
    db.all('notes').then((ns) => ns.filter((n) => n.hlId && n.bookId === R.book.id && n.vpage === a.p && !a.hl.some((h) => h.id === n.hlId)).forEach((n) => db.del('notes', n.id)));
  }
}
async function drawAnnots(vi, inner) {
  const ac = $('canvas.ac', inner); if (!ac) return;
  const a = await getAnnot(R.vps[vi].p);
  const x = ac.getContext('2d'), W = ac.width, H = ac.height, r = rot();
  x.clearRect(0, 0, W, H);
  const V = (px, py) => { const [u, v] = ROT.toView(px, py, r); return [u * W, v * H]; };
  const unit = r % 180 ? H : W;
  for (const it of a.items) {
    x.save();
    if (it.pts) {
      x.globalAlpha = it.t === 'hi' ? 0.35 : 1; x.strokeStyle = it.c; x.lineWidth = it.w * unit; x.lineCap = it.t === 'hi' ? 'butt' : 'round'; x.lineJoin = 'round';
      x.beginPath(); it.pts.forEach(([px, py], i) => { const [u, v] = V(px, py); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.stroke();
    } else if (it.t === 'st') {
      const [u, v] = V(it.x, it.y); const fs = unit * 0.035;
      x.font = `700 ${fs}px Readex Pro, sans-serif`; const tw = x.measureText(it.l).width;
      x.strokeStyle = it.c; x.fillStyle = '#fff'; x.lineWidth = fs * 0.12;
      const bw = tw + fs, bh = fs * 1.6;
      x.beginPath(); x.roundRect(u - bw / 2, v - bh / 2, bw, bh, fs * 0.35); x.fill(); x.stroke();
      x.fillStyle = it.c; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(it.l, u, v + fs * 0.05);
    } else if (it.t === 'sig') {
      x.strokeStyle = '#1f1b4d'; x.lineWidth = unit * 0.003; x.lineCap = 'round'; x.lineJoin = 'round';
      for (const s of it.s) { x.beginPath(); s.forEach(([sx, sy], i) => { const [u, v] = V(it.x + sx * it.w, it.y + sy * it.w * 0.4); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.stroke(); }
    }
    x.restore();
  }
}
async function undoRedo(k) {
  const st = k === 'undo' ? R.undo : R.redo, other = k === 'undo' ? R.redo : R.undo;
  const e = st.pop(); if (!e) return toast(k === 'undo' ? 'لا شيء للتراجع' : 'لا شيء للإعادة');
  other.push(e);
  const a = JSON.parse(k === 'undo' ? e.before : e.after);
  R.annots.set(e.p, a); await db.put('annots', a);
  for (const [vi, el] of R.rendered) if (R.vps[vi].p === e.p) { const inner = $('.pg-in', el); if (inner) { drawAnnots(vi, inner); drawSearchHl(vi, inner); } }
}

/* ---------- المسطرة والتمرير التلقائي ---------- */
function rulerMenu() {
  const s = sheet({ title: 'مسطرة القراءة والتمرير', body: `<div class="list">
    <button class="btn" data-r="ruler">${icon('columns')} ${$('.ruler', R.el) ? 'إخفاء المسطرة' : 'إظهار مسطرة القراءة'}</button>
    <button class="btn" data-r="auto">${icon('updown')} ${R.auto ? 'إيقاف التمرير التلقائي' : 'التمرير التلقائي'}</button></div>
    <div class="set col" style="margin-top:10px"><span>سرعة التمرير</span><input type="range" id="spd" min="5" max="150" value="${settings.scrollSpeed}"></div>` });
  s.el.querySelector('#spd').oninput = (e) => (settings.scrollSpeed = +e.target.value);
  s.el.onclick = (e) => { const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return; s.close(); r === 'ruler' ? toggleRuler() : (R.auto ? stopAuto() : startAuto()); };
}
function toggleRuler() {
  const ex = $('.ruler', R.el); if (ex) return ex.remove();
  const r = document.createElement('div'); r.className = 'ruler';
  const vr = R.view.getBoundingClientRect(), er = R.el.getBoundingClientRect();
  let top = vr.top - er.top + vr.height * 0.35;
  r.style.top = top + 'px'; r.style.height = settings.rulerH + 'px';
  r.innerHTML = `<span class="h mv" aria-label="حرّك">${icon('move')}</span><span class="h rs" aria-label="غيّر الارتفاع">${icon('updown')}</span>`;
  R.el.appendChild(r);
  const drag = (h, fn) => { h.onpointerdown = (e) => { e.stopPropagation(); h.setPointerCapture(e.pointerId); const y0 = e.clientY, t0 = parseFloat(r.style.top), h0 = parseFloat(r.style.height); h.onpointermove = (ev) => fn(ev.clientY - y0, t0, h0); h.onpointerup = () => (h.onpointermove = null); }; };
  drag($('.mv', r), (dy, t0) => (r.style.top = clamp(t0 + dy, 40, innerHeight - 80) + 'px'));
  drag($('.rs', r), (dy, t0, h0) => { const h = clamp(h0 + dy, 24, 300); r.style.height = h + 'px'; settings.rulerH = h; });
}
function startAuto() {
  if (isPdf() && !R.large && mode() !== 'scroll') { settings.viewMode = 'scroll'; relayout(); }
  R.auto = true; R.autoPaused = false;
  const bar = document.createElement('div'); bar.className = 'scbar';
  bar.innerHTML = `<button class="ib" data-c="stop" aria-label="إيقاف">${icon('x')}</button><button class="ib" data-c="slow" aria-label="أبطأ">${icon('minus')}</button><span class="small sp-l">${settings.scrollSpeed}</span><button class="ib" data-c="fast" aria-label="أسرع">${icon('plus')}</button><button class="ib" data-c="pp" aria-label="إيقاف مؤقت">${icon('pause')}</button>`;
  bar.onclick = (e) => {
    e.stopPropagation();
    const c = e.target.closest('[data-c]')?.dataset.c;
    if (c === 'stop') stopAuto();
    if (c === 'slow') settings.scrollSpeed = Math.max(5, settings.scrollSpeed - 5);
    if (c === 'fast') settings.scrollSpeed = Math.min(200, settings.scrollSpeed + 5);
    if (c === 'pp') { R.autoPaused = !R.autoPaused; e.target.closest('[data-c]').innerHTML = icon(R.autoPaused ? 'play' : 'pause'); }
    bar.querySelector('.sp-l').textContent = settings.scrollSpeed;
  };
  R.el.appendChild(bar);
  let last = performance.now(), acc = 0;
  const tick = (t) => {
    if (!R || !R.auto) return;
    const dt = (t - last) / 1000; last = t;
    if (!R.autoPaused) { acc += settings.scrollSpeed * dt; if (acc >= 1) { R.view.scrollTop += Math.floor(acc); acc -= Math.floor(acc); } }
    R.autoRaf = requestAnimationFrame(tick);
  };
  R.autoRaf = requestAnimationFrame(tick);
  R.el.classList.add('hide');
}
function stopAuto() { if (!R) return; R.auto = false; cancelAnimationFrame(R.autoRaf); $('.scbar', R.el)?.remove(); }

/* ---------- القراءة بصوت ---------- */
const synth = window.speechSynthesis;
function voices() { return (synth?.getVoices() || []); }
function pickVoice() {
  const vs = voices();
  return vs.find((v) => v.voiceURI === settings.ttsVoice) || vs.find((v) => /^ar/i.test(v.lang)) || null;
}
function applyRules(t) {
  for (const r of settings.ttsRules || []) {
    if (!r.from) continue;
    const f = r.from.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(^|[^\\p{L}\\p{M}])${f}(?=$|[^\\p{L}\\p{M}])`, 'gu'), `$1${r.to}`);
  }
  return t;
}
async function sentencesForPage() {
  // PDF: من طبقة النص مع التظليل
  if (R.large) {
    const lp = R.pagesEl.querySelector(`.lp[data-i="${R.cur}"]`);
    if (lp) return $$('.ls', lp).map((s) => ({ text: s.textContent, on: () => { s.classList.add('tts-on'); s.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, off: () => s.classList.remove('tts-on') }));
  }
  if (!isPdf()) {
    const blocks = $$('.epub p, .epub h1, .epub h2, .epub h3, .epub h4, .epub li, .epub blockquote, .epub div:not(:has(p,div))', R.pagesEl).filter((b) => b.textContent.trim());
    const set = new Set(blocks);
    const top = blocks.filter((b) => { let p = b.parentElement; while (p) { if (set.has(p)) return false; p = p.parentElement; } return true; });
    return top.map((b) => ({ text: b.textContent, on: () => { b.classList.add('tts-on'); b.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, off: () => b.classList.remove('tts-on') }));
  }
  let el = R.pagesEl.querySelector(`.pg[data-i="${R.cur}"]`);
  if (el && !el.querySelector('.textLayer span')) { R.rendered.delete(R.cur); await drawPage(R.cur, el); }
  const spans = el ? $$('.textLayer span:not(.markedContent)', el).filter((s) => s.textContent.trim()) : [];
  if (!spans.length) {
    const t = await vpText(R.cur);
    return splitSentences(t).filter((s) => s.trim()).map((s) => ({ text: s, on() {}, off() {} }));
  }
  const out = []; let buf = [], txt = '';
  for (const s of spans) {
    buf.push(s); txt += s.textContent + ' ';
    if (/[.!؟?:]\s*$/.test(s.textContent) || txt.length > 220) { const b = buf; out.push({ text: txt, on: () => b.forEach((x) => x.classList.add('tts')), off: () => b.forEach((x) => x.classList.remove('tts')) }); buf = []; txt = ''; }
  }
  if (buf.length) { const b = buf; out.push({ text: txt, on: () => b.forEach((x) => x.classList.add('tts')), off: () => b.forEach((x) => x.classList.remove('tts')) }); }
  return out;
}
function toggleTts() { R.tts ? stopTts() : startTts(); }
async function startTts() {
  if (!synth) return toast('القراءة بصوت غير مدعومة في هذا المتصفح');
  if (!voices().some((v) => /^ar/i.test(v.lang))) toast('لا يوجد صوت عربي مثبت؛ سيُستخدم الصوت الافتراضي. ثبّت صوتًا عربيًا من إعدادات الجهاز.', 4500);
  R.tts = { playing: true, idx: 0, list: await sentencesForPage(), follow: true };
  renderTbar();
  speakNext();
}
function speakNext() {
  const T = R?.tts; if (!T || !T.playing) return;
  if (T.idx >= T.list.length) {
    if (R.cur >= R.vps.length - 1) return stopTts();
    if (T.sleepAtEnd) return stopTts();
    if (isPdf() && !R.large && mode() !== 'scroll') step(1); else goTo(R.cur + 1, false);
    setTimeout(async () => { if (!R?.tts) return; T.list = await sentencesForPage(); T.idx = 0; renderTbar(); speakNext(); }, 600);
    return;
  }
  const s = T.list[T.idx];
  const u = new SpeechSynthesisUtterance(applyRules(s.text));
  const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ar';
  u.rate = settings.ttsRate;
  u.onstart = () => s.on();
  u.onend = () => { s.off(); if (R?.tts === T && T.playing) { T.idx++; speakNext(); } };
  u.onerror = () => { s.off(); };
  T.u = u;
  synth.speak(u);
}
function speakText(t) { synth?.cancel(); const u = new SpeechSynthesisUtterance(applyRules(t)); const v = pickVoice(); if (v) u.voice = v; u.lang = v?.lang || 'ar'; u.rate = settings.ttsRate; synth?.speak(u); }
function stopTts() {
  if (!R?.tts) return;
  R.tts.playing = false; R.tts.list?.forEach((s) => s.off());
  synth?.cancel(); clearTimeout(R.tts.sleepT);
  R.tts = null; $('.tbar', R.el)?.remove(); showChrome();
}
function renderTbar() {
  $('.tbar', R.el)?.remove();
  const T = R.tts; if (!T) return;
  const bar = document.createElement('div'); bar.className = 'tbar';
  bar.innerHTML = `<button class="ib" data-c="x" aria-label="إيقاف">${icon('x')}</button><button class="ib" data-c="slow" aria-label="أبطأ">${icon('minus')}</button>
    <span class="lbl">${isPdf() ? "ص" : "فصل"} ${arNum(R.cur + 1)} · <bdi>×${arNum(settings.ttsRate)}</bdi></span><button class="ib" data-c="fast" aria-label="أسرع">${icon('plus')}</button>
    <button class="ib" data-c="pp" aria-label="تشغيل/إيقاف مؤقت">${icon(T.playing ? 'pause' : 'play')}</button>
    <button class="ib" data-c="re" aria-label="أعد الصفحة">${icon('repeat')}</button>
    <button class="ib ${T.sleepT || T.sleepAtEnd ? 'on' : ''}" data-c="sleep" aria-label="مؤقت النوم">${icon('moon')}</button>
    <button class="ib" data-c="set" aria-label="الصوت وقواعد النطق">${icon('sliders')}</button>`;
  bar.onclick = async (e) => {
    e.stopPropagation();
    const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
    if (c === 'x') return stopTts();
    if (c === 'slow' || c === 'fast') { settings.ttsRate = clamp(+(settings.ttsRate + (c === 'fast' ? 0.1 : -0.1)).toFixed(1), 0.5, 2.5); restartSentence(); renderTbar(); }
    if (c === 'pp') { if (T.playing) { T.playing = false; synth.cancel(); T.list[T.idx]?.off(); } else { T.playing = true; speakNext(); } renderTbar(); }
    if (c === 're') { synth.cancel(); T.list.forEach((s) => s.off()); T.list = await sentencesForPage(); T.idx = 0; T.playing = true; speakNext(); renderTbar(); }
    if (c === 'sleep') sleepSheet();
    if (c === 'set') ttsSettings();
  };
  R.el.appendChild(bar);
}
function restartSentence() { const T = R.tts; if (!T?.playing) return; synth.cancel(); T.list[T.idx]?.off(); setTimeout(speakNext, 50); }
function sleepSheet() {
  const T = R.tts;
  const s = sheet({ title: 'مؤقت النوم', body: `<div class="list">${[[0, 'إيقاف المؤقت'], [10, 'بعد ١٠ دقائق'], [20, 'بعد ٢٠ دقيقة'], [30, 'بعد ٣٠ دقيقة'], [60, 'بعد ساعة'], [-1, 'في نهاية هذه الصفحة']].map(([m, l]) => `<button class="btn" data-m="${m}">${l}</button>`).join('')}</div>` });
  s.el.onclick = (e) => {
    const m = e.target.closest('[data-m]'); if (!m || !T) return;
    clearTimeout(T.sleepT); T.sleepT = null; T.sleepAtEnd = false;
    const v = +m.dataset.m;
    if (v > 0) { T.sleepT = setTimeout(() => { stopTts(); toast('توقفت القراءة. تصبح على خير.'); }, v * 60000); toast(`ستتوقف القراءة بعد ${arNum(v)} دقيقة`); }
    if (v === -1) { T.sleepAtEnd = true; toast('ستتوقف القراءة في نهاية الصفحة'); }
    s.close(); renderTbar();
  };
}
function ttsSettings() {
  const vs = voices();
  const rules = settings.ttsRules || [];
  const s = sheet({
    title: 'الصوت وقواعد النطق',
    body: `<label class="form"><span class="small muted">الصوت</span><select id="vsel"><option value="">تلقائي (عربي إن وُجد)</option>${vs.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === settings.ttsVoice ? 'selected' : ''}>${esc(v.name)} — ${esc(v.lang)}</option>`).join('')}</select></label>
      <div class="sec-t">قواعد النطق</div><p class="small muted">كلمة تُقرأ بطريقة أخرى. مثلًا «ص» تُقرأ «صفحة»، و«رضي الله عنه» بدل «رض».</p>
      <div id="rl" class="list">${rules.map((r, i) => `<div class="row" style="flex-wrap:nowrap"><input value="${esc(r.from)}" data-i="${i}" data-k="from" placeholder="المكتوب"><input value="${esc(r.to)}" data-i="${i}" data-k="to" placeholder="المنطوق"><button class="ib" data-del="${i}" aria-label="حذف">${icon('trash')}</button></div>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn" id="radd">${icon('plus')} قاعدة</button></div>`,
  });
  s.el.querySelector('#vsel').onchange = (e) => (settings.ttsVoice = e.target.value);
  s.el.oninput = (e) => { const i = e.target.dataset.i; if (i == null) return; rules[+i][e.target.dataset.k] = e.target.value; settings.ttsRules = rules; };
  s.el.querySelector('#radd').onclick = () => { rules.push({ from: '', to: '' }); settings.ttsRules = rules; s.close(); ttsSettings(); };
  s.el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { rules.splice(+b.dataset.del, 1); settings.ttsRules = rules; s.close(); ttsSettings(); }));
}
export function readerOpen() { return !!R; }
