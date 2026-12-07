// القراءة المتوازية: كتابان على شاشة واحدة مع التقليب المرتبط
import { $, $$, esc, db, icon, toast, sheet, clamp, arNum } from './util.js';
import { openDoc } from './doc.js';

export async function pickParallel(firstId, firstPage) {
  const books = (await db.all('books')).sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
  if (books.length < 2) return toast('أضف كتابين على الأقل للقراءة المتوازية');
  const sel = firstId ? [firstId] : [];
  const s = sheet({ title: 'اختر كتابين', body: `<p class="small muted">قارن بين نسختين، أو اقرأ الشرح بجانب أصله.</p><div class="list" id="pl">${books.map((b) => `<label class="set"><span>${esc(b.title)} <span class="pill">${b.type.toUpperCase()}</span></span><input type="checkbox" value="${b.id}" ${sel.includes(b.id) ? 'checked' : ''}></label>`).join('')}</div><div class="row end" style="margin-top:12px"><button class="btn primary" id="pgo">افتح معًا</button></div>` });
  s.el.querySelector('#pgo').onclick = () => {
    const ids = $$('input:checked', s.el).map((i) => i.value);
    if (ids.length !== 2) return toast('اختر كتابين بالضبط');
    s.close();
    openParallel(ids.map((id) => books.find((b) => b.id === id)), firstPage);
  };
}

async function openParallel(bks, firstPage) {
  const el = document.createElement('div');
  el.className = 'par';
  el.innerHTML = `<header class="par-h"><h1>قراءة متوازية</h1><button class="chip on" id="lnk">${icon('link')} تقليب مرتبط</button><button class="ib" id="px" aria-label="إغلاق">${icon('x')}</button></header>
    <div class="par-body" style="flex:1;display:flex;flex-direction:column;min-height:0">${bks.map((b, i) => `<section class="par-pane" data-i="${i}"><div class="par-ctl"><b>${esc(b.title)}</b><button class="ib" data-c="zo" aria-label="تصغير">${icon('minus')}</button><button class="ib" data-c="zi" aria-label="تكبير">${icon('plus')}</button><button class="btn ghost sm" data-c="prev">السابق</button><span class="lbl"></span><button class="btn ghost sm" data-c="next">التالي</button></div><div class="par-v"></div></section>`).join('')}</div>`;
  document.body.appendChild(el);
  let linked = true;
  const panes = await Promise.all(bks.map(async (b, i) => ({ b, doc: await openDoc(b), page: i === 0 && firstPage ? firstPage : b.page || 1, zoom: 1, el: $$('.par-pane', el)[i] })));
  const draw = async (P) => {
    const v = $('.par-v', P.el);
    $('.lbl', P.el).textContent = `${P.doc.kind === 'pdf' ? 'ص' : 'فصل'} ${arNum(P.page)} / ${arNum(P.doc.numPages)}`;
    if (P.doc.kind === 'epub') { const ch = await P.doc.chapter(P.page); v.innerHTML = `<article class="epub" dir="auto" style="font-size:${17 * P.zoom}px;padding:12px 16px">${ch.html}</article>`; return; }
    const page = await P.doc.page(P.page);
    const v1 = page.getViewport({ scale: 1 });
    const w = (v.clientWidth - 16) * P.zoom, sc = w / v1.width, vp = page.getViewport({ scale: sc });
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const c = document.createElement('canvas'); c.width = vp.width * dpr; c.height = vp.height * dpr; c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
    P.task?.cancel?.();
    P.task = page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] });
    try { await P.task.promise; v.innerHTML = ''; v.appendChild(c); v.scrollTop = 0; } catch {}
  };
  const flip = (i, d) => {
    const targets = linked ? panes : [panes[i]];
    for (const P of targets) { const np = clamp(P.page + d, 1, P.doc.numPages); if (np !== P.page) { P.page = np; draw(P); } }
  };
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]'); if (!c) return;
    const i = +c.closest('.par-pane').dataset.i, P = panes[i];
    if (c.dataset.c === 'next') flip(i, 1);
    if (c.dataset.c === 'prev') flip(i, -1);
    if (c.dataset.c === 'zi') { P.zoom = clamp(P.zoom * 1.25, 0.5, 4); draw(P); }
    if (c.dataset.c === 'zo') { P.zoom = clamp(P.zoom / 1.25, 0.5, 4); draw(P); }
  });
  $('#lnk', el).onclick = (e) => { linked = !linked; e.currentTarget.classList.toggle('on', linked); toast(linked ? 'التقليب مرتبط: يتحرك الكتابان معًا' : 'كل كتاب يتحرك وحده'); };
  const onKey = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') flip(0, 1); if (e.key === 'ArrowRight') flip(0, -1); };
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); ro.disconnect(); };
  $('#px', el).onclick = close;
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => { clearTimeout(ro.t); ro.t = setTimeout(() => panes.forEach(draw), 200); });
  ro.observe(el);
  panes.forEach(draw);
}
