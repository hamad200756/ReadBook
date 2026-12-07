// التعرف على النص (OCR) للكتب الممسوحة عبر Tesseract.js
import { $, esc, db, icon, toast, sheet, seg, bindSeg, download, arNum, emit } from './util.js';
import { openDoc } from './doc.js';

const TV = new URL('../vendor/tesseract/', import.meta.url).href;
const TESS = TV + 'tesseract.min.js';
const job = { running: false, bookId: null, done: 0, total: 0, conf: [], cancel: false };
let tessP;
function loadTess() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessP) tessP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = TESS; s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('تعذّر تحميل محرك التعرف.')); }; document.head.appendChild(s); });
  return tessP;
}
function parseRange(s, max) {
  const out = new Set();
  for (const part of String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).split(/[,،\s]+/)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/); if (!m) continue;
    const a = +m[1], b = +(m[2] || m[1]);
    for (let i = Math.max(1, Math.min(a, b)); i <= Math.min(max, Math.max(a, b)); i++) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

export async function openOcr(book, curPage = 1, onDone) {
  const doc = await openDoc(book);
  const n = doc.numPages;
  let rec = await db.get('texts', book.id);
  const st = { lang: book.ocrLang || 'ara', scope: 'all', range: `1-${n}`, awake: false };
  const s = sheet({
    title: 'التعرف على نص الكتاب', full: true,
    body: `<div style="text-align:center"><b>${esc(book.title)}</b><p class="small muted" id="ost"></p><div class="progress"><i id="opr" style="width:0"></i></div><p id="oconf" style="margin-top:12px"></p></div>
      <div class="sec-t">لغة النص</div>${seg('lang', [['ara', 'عربي'], ['eng', 'إنجليزي'], ['ara+eng', 'عربي وإنجليزي']], st.lang)}
      <div class="sec-t">الصفحات</div>${seg('scope', [['all', `كل الصفحات (${arNum(n)})`], ['range', 'صفحات محددة']], st.scope)}
      <input id="orng" value="${st.range}" style="margin-top:8px;display:none" placeholder="مثلًا 2-12، 15">
      <label class="set"><span>إبقاء الشاشة مضاءة أثناء التعرف</span><input type="checkbox" id="oaw"></label>
      <div class="row"><button class="btn primary" id="ogo">${icon('check')} ابدأ التعرف</button><button class="btn" id="ostop" style="display:none">إيقاف</button></div>
      <div class="sec-t">صفحة واحدة</div>
      <div class="row" style="flex-wrap:nowrap"><input type="number" id="opg" min="1" max="${n}" value="${curPage}" placeholder="رقم الصفحة"><button class="btn" id="o1">${icon('text')} أعد هذه الصفحة</button></div>
      <div class="row" style="margin-top:14px"><button class="btn" id="otxt">${icon('download')} حفظ النص (txt)</button><button class="btn danger" id="odel">${icon('trash')} حذف النص المستخرج</button></div>
      <div class="warnbox">التعرف على العربية تجريبي: يبقى النص تقريبيًا، وخصوصًا في المشكول والجداول والأعمدة المتعددة. تعمل المعالجة على جهازك بلا إنترنت. تتوقف المعالجة عند إغلاق التطبيق وتتابع من آخر صفحة محفوظة.</div>`,
  });
  const upd = () => {
    const ocrPages = rec?.source === 'ocr' ? rec.pages.filter((p) => p != null).length : 0;
    const running = job.running && job.bookId === book.id;
    $('#ost', s.el).textContent = running ? `يتعرف: ${arNum(job.done)} من ${arNum(job.total)} صفحة` : ocrPages ? `اكتمل التعرف: ${arNum(ocrPages)} من ${arNum(n)} صفحة` : 'لم يبدأ التعرف بعد';
    $('#opr', s.el).style.width = (running ? job.done / job.total : ocrPages / n) * 100 + '%';
    const conf = running ? avg(job.conf) : rec?.conf;
    $('#oconf', s.el).innerHTML = conf ? `<span class="badge-ok">نص تقريبي ${arNum(Math.round(conf))}٪</span>` : '';
    $('#ogo', s.el).innerHTML = `${icon('check')} ${ocrPages ? 'إعادة التعرف' : 'ابدأ التعرف'}`;
    $('#ogo', s.el).disabled = running; $('#ostop', s.el).style.display = running ? '' : 'none';
  };
  bindSeg(s.el, (k, v) => { st[k] = v; if (k === 'scope') $('#orng', s.el).style.display = v === 'range' ? '' : 'none'; });
  const iv = setInterval(async () => { if (!document.body.contains(s.el)) return clearInterval(iv); rec = await db.get('texts', book.id); upd(); }, 1000);
  $('#ogo', s.el).onclick = () => { const pages = st.scope === 'all' ? Array.from({ length: n }, (_, i) => i + 1) : parseRange($('#orng', s.el).value, n); if (!pages.length) return toast('حدّد الصفحات'); run(book, doc, pages, st.lang, $('#oaw', s.el).checked, onDone); setTimeout(upd, 100); };
  $('#ostop', s.el).onclick = () => { job.cancel = true; };
  $('#o1', s.el).onclick = () => { const p = +$('#opg', s.el).value; if (p >= 1 && p <= n) run(book, doc, [p], st.lang, false, onDone); };
  $('#otxt', s.el).onclick = async () => { rec = await db.get('texts', book.id); if (!rec) return toast('لا نص بعد'); download(new Blob([rec.pages.map((p, i) => `— صفحة ${i + 1} —\n${p || ''}`).join('\n\n')], { type: 'text/plain;charset=utf-8' }), `${book.title}.txt`); };
  $('#odel', s.el).onclick = async () => { await db.del('texts', book.id); rec = null; toast('حُذف النص المستخرج'); upd(); };
  upd();
}
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

async function run(book, doc, pages, lang, awake, onDone) {
  if (job.running) return toast('هناك تعرف جارٍ بالفعل');
  Object.assign(job, { running: true, bookId: book.id, done: 0, total: pages.length, conf: [], cancel: false });
  let lock = null;
  try {
    if (awake && navigator.wakeLock) lock = await navigator.wakeLock.request('screen').catch(() => null);
    const T = await loadTess();
    toast('يجهّز محرك التعرف…');
    const worker = await T.createWorker(lang, 1, { workerPath: TV + 'worker.min.js', corePath: TV + 'core', langPath: TV + 'lang', gzip: false });
    let rec = await db.get('texts', book.id);
    if (!rec || rec.source !== 'ocr') rec = { id: book.id, pages: new Array(doc.numPages).fill(null), source: 'ocr', hasText: true, prev: rec?.pages };
    const confs = rec.confs || {};
    for (const p of pages) {
      if (job.cancel) break;
      const page = await doc.page(p);
      const v1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: Math.min(3, 2200 / v1.width) });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const { data } = await worker.recognize(c);
      rec.pages[p - 1] = data.text.trim();
      confs[p] = data.confidence; job.conf.push(data.confidence);
      rec.confs = confs; rec.conf = avg(Object.values(confs));
      await db.put('texts', rec);
      job.done++;
    }
    await worker.terminate();
    book.ocrLang = lang; await db.put('books', book);
    toast(`اكتمل التعرف على نص «${book.title}» • نص تقريبي ${arNum(Math.round(rec.conf || 0))}٪`, 4500);
    onDone && onDone();
    emit('library-changed');
  } catch (e) {
    console.error(e); toast(e.message || 'تعذّر التعرف على النص', 5000);
  } finally { job.running = false; lock?.release?.(); }
}
