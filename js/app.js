import './native.js';
// الواجهة الرئيسية: الرئيسية، المكتبة والرفوف، الدفتر، الاستيراد، البحث الشامل، الإعدادات
import { $, $$, esc, uid, db, icon, toast, sheet, ask, confirmBox, settings, seg, bindSeg, download, findAll, snippet, arNum, today, bus, copyText } from './util.js';
import { openDoc, dropDoc, thumbFromPdf, indexPdfText, indexEpubText } from './doc.js';

const app = $('#app');
const state = { tab: 'home', filter: 'all', q: '' };
export const FEATURES = [
  ['قراءة هادئة بلا زحام', 'تختفي الأزرار بعد لحظات وتبقى الصفحة وحدها. المس الوسط لتظهر الأدوات.'],
  ['تمرير أو صفحة أو صفحتان', 'اقرأ بالتمرير الطويل أو صفحة أو صفحتين متجاورتين، وغيّر اتجاه الكتاب.'],
  ['لمسة تقلّب وإصبعان يكبّران', 'المس جانب الشاشة لتقلّب، وقرّب إصبعين أو المس مرتين لتكبّر. وغيّر ما تفعله كل منطقة.'],
  ['القراءة المكبّرة', 'يعيد ترتيب نص الصفحة بخط كبير يناسب شاشتك.'],
  ['التدوير والقلب والوضوح', 'دوّر الصفحة واقلبها وارفع التباين وثخّن الحبر، والملف لا يتغيّر.'],
  ['الوضع الليلي وراحة العين', 'خلفية داكنة وتقليل للضوء الأزرق وتشغيل تلقائي مساءً.'],
  ['الحبر الإلكتروني', 'أبيض وأسود بلا حركة ولا ظلال، صفحة صفحة.'],
  ['قراءة ملفين معًا', 'افتح كتابين على الشاشة نفسها مع التقليب المرتبط.'],
  ['لا تضيع في الكتاب', 'علامات وفهرس وملاحظات، وزر «ارجع إلى حيث كنت».'],
  ['البحث داخل الكتاب', 'لا يفرّق البحث بين الهمزات والتشكيل والتاء المربوطة.'],
  ['خريطة الكتاب', 'الكتاب كله في شبكة عليها موضع قراءتك وعلاماتك وتأشيرك.'],
  ['مسطرة القراءة والتمرير التلقائي', 'مسطرة تلوّن السطر، وتمرير يتحرك وحده بالسرعة التي تختارها.'],
  ['القراءة بصوت', 'يقرأ التطبيق الصفحات وأنت تتابع الكلام المظلّل، مع مؤقت نوم وقواعد نطق.'],
  ['التأشير', 'ظلّل واكتب وارسم وضع ملصقاتك وتوقيعك في طبقة فوق الملف.'],
  ['الاقتباس', 'حوّل الجملة إلى بطاقة صورة جميلة أو انسخها مع اسم الكتاب والصفحة.'],
  ['المفردات والبطاقات', 'احفظ الكلمة ومعناها لتصير بطاقة مراجعة، وصدّرها لتطبيق Anki.'],
  ['البحث في كل المكتبة', 'كلمة واحدة تبحث في كل كتبك وملاحظاتك، ورفوف بأسماء من عندك.'],
  ['الماسح', 'صوّر الورقة فيقصّها التطبيق ويعدّل زواياها ويجمعها في PDF واحد.'],
  ['الكتب المصوّرة تصير نصًا', 'يقرأ الصور ويحوّلها إلى نص تبحث فيه وتسمعه.'],
  ['الدفتر', 'كل تظليلك وملاحظاتك واقتباساتك ومفرداتك في مكان واحد.'],
  ['إحصاءات وهدف يومي', 'صفحات اليوم ودقائق القراءة وأيامك المتتالية.'],
  ['نسخة احتياطية', 'صدّر ملاحظاتك وتأشيرك ورفوفك في ملف واحد واستعدها متى شئت.'],
  ['بلا إنترنت وبخصوصية تامة', 'كتبك تبقى على جهازك. يُثبَّت كتطبيق ويعمل دون اتصال.'],
];

/* ------------ الاستيراد ------------ */
export async function importFiles(files) {
  const imgs = [];
  for (const file of files) {
    const n = file.name.toLowerCase();
    if (file.type.startsWith('image/')) { imgs.push(file); continue; }
    const type = n.endsWith('.epub') || file.type === 'application/epub+zip' ? 'epub' : (n.endsWith('.pdf') || file.type === 'application/pdf' ? 'pdf' : null);
    if (!type) { toast(`صيغة غير مدعومة: ${file.name}`); continue; }
    await addBook(file, type, file.name.replace(/\.(pdf|epub)$/i, ''));
  }
  if (imgs.length) { const m = await import('./scanner.js'); m.openScanner(imgs); }
}
export async function addBook(blob, type, title, extra = {}) {
  const id = uid();
  toast(`يضيف «${title}»…`);
  await db.put('files', { id, blob });
  const book = { id, title, author: '', type, pages: 0, page: 1, maxPage: 1, addedAt: Date.now(), openedAt: 0, finished: false, shelves: [], bookmarks: [], size: blob.size, view: {}, ...extra };
  try {
    const doc = await openDoc(book);
    book.pages = doc.numPages;
    if (type === 'pdf') {
      book.cover = await thumbFromPdf(doc);
      try { const md = await doc.pdf.getMetadata(); if (md?.info?.Author) book.author = md.info.Author; } catch {}
    } else {
      if (doc.title) book.title = doc.title;
      book.author = doc.author || '';
      book.cover = await doc.cover();
    }
    await db.put('books', book);
    render();
    toast(`أُضيف «${book.title}»`);
    // فهرسة النص للبحث الشامل في الخلفية
    (type === 'pdf' ? indexPdfText(book, doc) : indexEpubText(book, doc)).then(async (t) => {
      if (type === 'pdf' && !t.hasText) { book.scanned = true; await db.put('books', book); render(); }
    }).catch(console.warn);
  } catch (e) {
    console.error(e);
    await db.del('files', id);
    toast('تعذّر فتح الملف: ' + (e.message || e));
    return null;
  }
  return book;
}
function pickFiles(accept = '.pdf,.epub,application/pdf,application/epub+zip,image/*', multiple = true) {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = accept; i.multiple = multiple;
  i.onchange = () => i.files.length && importFiles([...i.files]);
  i.click();
}

/* ------------ البيانات ------------ */
async function loadAll() {
  const [books, notes, annots, shelves] = await Promise.all([db.all('books'), db.all('notes'), db.all('annots'), db.all('shelves')]);
  const noted = new Set([...notes.map((n) => n.bookId), ...annots.filter((a) => a.items?.length || a.hl?.length).map((a) => a.bookId)]);
  return { books, notes, annots, shelves, noted };
}
const pct = (b) => (b.pages ? Math.round((b.page / b.pages) * 100) : 0);

/* ------------ الرسم ------------ */
export async function render() {
  const data = await loadAll();
  const body = state.tab === 'home' ? homeView(data) : state.tab === 'library' ? await libraryView(data) : await notebookView(data);
  app.innerHTML = `<main class="app-main">
    <div class="topbar"><span class="ib" style="pointer-events:none">${icon('search')}</span>
      <input id="gq" type="search" placeholder="ابحث في مكتبتك" value="${esc(state.q)}" aria-label="ابحث في مكتبتك" enterkeyhint="search">
      <button class="ib" id="helpBtn" aria-label="المزايا">${icon('help')}</button>
      <button class="ib" id="menuBtn" aria-label="القائمة">${icon('menu')}</button></div>
    ${body}</main>
    ${state.tab !== 'notebook' ? `<button class="fab" id="addBtn">${icon('plus')} إضافة</button>` : ''}
    <nav class="tabbar">
      ${[['home', 'الرئيسية', 'home'], ['library', 'المكتبة', 'library'], ['notebook', 'الدفتر', 'notebook']].map(([k, l, ic]) => `<button data-tab="${k}" class="${state.tab === k ? 'on' : ''}"><span class="i">${icon(ic)}</span>${l}</button>`).join('')}
    </nav>`;
  bind(data);
}

function bookCard(b) {
  const cover = b.cover ? `style="background-image:url('${b.cover}')"` : '';
  return `<div class="bk" data-open="${b.id}" role="button" tabindex="0" aria-label="${esc(b.title)}">
    <div class="cv" ${cover}>${b.cover ? '' : `<div class="ph" style="background:#5a1f2e">${esc(b.title)}</div>`}
      <button class="more" data-more="${b.id}" aria-label="خيارات">${icon('dots')}</button>
      <span class="tag t-${b.type}">${b.type.toUpperCase()}</span>
      ${b.openedAt ? `<span class="prog"><i style="width:${pct(b)}%"></i></span>` : ''}</div>
    <h4>${esc(b.title)}${b.scanned ? ' <span class="pill">ممسوح</span>' : ''}</h4>
    <p>${b.type === 'epub' ? `${arNum(b.pages)} فصل` : `${b.pages} صفحة`}${b.finished ? ' · أنهيته' : ''}</p></div>`;
}

function filtered(data) {
  let bs = data.books.slice();
  const q = state.q.trim();
  if (q) { const { norm } = window.__u; bs = bs.filter((b) => norm(b.title + ' ' + (b.author || '')).includes(norm(q))); }
  const f = state.filter;
  if (f === 'reading') bs = bs.filter((b) => b.openedAt && !b.finished);
  if (f === 'done') bs = bs.filter((b) => b.finished);
  if (f === 'unread') bs = bs.filter((b) => !b.openedAt);
  if (f === 'notes') bs = bs.filter((b) => data.noted.has(b.id));
  const s = settings.sort;
  bs.sort((a, b) => s === 'title' ? a.title.localeCompare(b.title, 'ar') : s === 'added' ? b.addedAt - a.addedAt : (b.openedAt || b.addedAt / 1e3) - (a.openedAt || a.addedAt / 1e3));
  return bs;
}

function homeView(data) {
  const last = data.books.filter((b) => b.openedAt).sort((a, b) => b.openedAt - a.openedAt)[0];
  const bs = filtered(data);
  const sortL = { opened: 'الأحدث فتحًا', added: 'الأحدث إضافة', title: 'العنوان' }[settings.sort];
  if (!data.books.length) return `<div class="brand"><div class="brand-mark">${icon('logo')}</div><div><h1>مكتبتك الرقمية</h1><p>قارئ الكتب والـPDF الذي يحترم كتبك</p></div></div>
    <div class="empty"><h3>مكتبتك تنتظر أول كتاب</h3><p class="muted">أضف ملف PDF أو EPUB من جهازك، أو اسحبه إلى هنا. ويمكنك تصوير أوراق بالماسح.</p>
    <div class="row" style="justify-content:center"><button class="btn primary" id="add2">${icon('plus')} أضف كتابًا</button><button class="btn" id="scan2">${icon('camera')} الماسح</button><button class="btn ghost" id="demo">جرّب بكتاب نموذجي</button></div></div>
    <div class="section-t"><h3>${arNum(23)} ميزة من داخل التطبيق</h3><span class="muted small">بلا إعلانات · بلا اشتراكات · بلا علامات مائية</span></div>
    <div class="feat-list">${FEATURES.map(([t, d], i) => `<div class="feat"><span class="n">${arNum(i + 1)}</span><div><b>${t}</b><small>${d}</small></div></div>`).join('')}</div>`;
  return `${last ? `<button class="cont" data-open="${last.id}"><span class="cv" style="${last.cover ? `background-image:url('${last.cover}')` : 'background:#5a1f2e'}"></span>
      <span style="flex:1"><small>تابع من حيث توقفت</small><h3>${esc(last.title)}</h3>
      <small>${last.type === 'epub' ? 'فصل' : 'صفحة'} ${arNum(last.page)} من ${arNum(last.pages)} · <span class="pill" style="background:rgba(255,255,255,.15);color:#fff">${last.type.toUpperCase()}</span> ${arNum(pct(last))}٪ مكتمل</small>
      <span class="bar" style="display:block"><i style="width:${pct(last)}%"></i></span></span></button>` : ''}
    <div class="chips">${[['all', 'الكل'], ['reading', 'أقرؤه'], ['done', 'أنهيته'], ['unread', 'لم يُقرأ'], ['notes', 'مع ملاحظات']].map(([k, l]) => `<button class="chip ${state.filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="lib-h"><h2>كتبي</h2><button class="btn ghost sm" id="sortBtn">${icon('sort')} ${sortL}</button></div>
    ${bs.length ? `<div class="grid">${bs.map(bookCard).join('')}</div>` : `<p class="muted">لا كتب في هذا التصنيف.</p>`}`;
}

async function libraryView(data) {
  const stats = await db.all('stats');
  const t = today();
  const td = stats.find((s) => s.id === t) || { pages: 0, seconds: 0 };
  let streak = 0; { const d = new Date(); for (;;) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const s = stats.find((x) => x.id === k); if (s && s.pages > 0) { streak++; d.setDate(d.getDate() - 1); } else if (k === t) { d.setDate(d.getDate() - 1); } else break; } }
  const days = []; { const d = new Date(); d.setDate(d.getDate() - 6); for (let i = 0; i < 7; i++) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; days.push({ k, p: stats.find((x) => x.id === k)?.pages || 0, l: d.toLocaleDateString('ar', { weekday: 'short' }) }); d.setDate(d.getDate() + 1); } }
  const mx = Math.max(settings.dailyGoal, ...days.map((d) => d.p));
  const shelfBooks = (sid) => data.books.filter((b) => (b.shelves || []).includes(sid));
  return `<div class="section-t"><h3>أدوات</h3></div>
    <div class="row">
      <button class="btn" id="scanBtn">${icon('camera')} الماسح</button>
      <button class="btn" id="parBtn">${icon('columns')} قراءة متوازية</button>
      <button class="btn" id="allSearch">${icon('search')} بحث في كل الكتب</button>
      <button class="btn" id="vocabBtn">${icon('cards')} مراجعة المفردات</button></div>
    <div class="section-t"><h3>قراءتك</h3><button class="btn ghost sm" id="goalBtn">الهدف: ${arNum(settings.dailyGoal)} صفحة</button></div>
    <div class="stats">
      <div class="stat"><b>${arNum(td.pages)}<small style="font-size:14px"> / ${arNum(settings.dailyGoal)}</small></b><span>صفحات اليوم</span><div class="progress" style="margin-top:6px"><i style="width:${Math.min(100, td.pages / settings.dailyGoal * 100)}%"></i></div></div>
      <div class="stat"><b>${arNum(Math.round(td.seconds / 60))}</b><span>دقيقة قراءة اليوم</span></div>
      <div class="stat"><b>${arNum(streak)}</b><span>أيام متتالية</span></div>
      <div class="stat"><b>${arNum(data.books.filter((b) => b.finished).length)}</b><span>كتب أنهيتها</span></div></div>
    <div class="card" style="margin-top:10px;padding-bottom:28px"><span class="small muted">صفحات آخر سبعة أيام</span>
      <div class="bars">${days.map((d) => `<div class="${d.k === t ? 't' : ''}" style="height:${Math.max(3, d.p / mx * 100)}%" title="${d.p}"><span>${d.l}</span></div>`).join('')}</div></div>
    <div class="section-t"><h3>رفوفي</h3><button class="btn sm" id="newShelf">${icon('plus')} رف جديد</button></div>
    ${data.shelves.length ? data.shelves.map((s) => `<div class="card" style="margin-bottom:12px"><div class="row sp"><b>${esc(s.name)} <span class="muted small">· ${arNum(shelfBooks(s.id).length)}</span></b>
      <span><button class="ib" data-rshelf="${s.id}" aria-label="إعادة التسمية">${icon('edit')}</button><button class="ib" data-dshelf="${s.id}" aria-label="حذف الرف">${icon('trash')}</button></span></div>
      ${shelfBooks(s.id).length ? `<div class="grid" style="margin-top:8px">${shelfBooks(s.id).map(bookCard).join('')}</div>` : '<p class="muted small">رف فارغ. أضف إليه كتبًا من قائمة الكتاب ⋮.</p>'}</div>`).join('') : '<p class="muted">رتّب كتبك على رفوف بأسماء تختارها: «للدراسة»، «تراث»، «أقرؤه مع ابني»…</p>'}
    <div class="section-t"><h3>كل الكتب</h3><span class="muted small">${arNum(data.books.length)} كتاب</span></div>
    <div class="grid">${data.books.map(bookCard).join('')}</div>`;
}

async function notebookView(data) {
  const vocab = await db.all('vocab');
  const sub = state.nb || 'notes';
  const byId = Object.fromEntries(data.books.map((b) => [b.id, b]));
  const notes = data.notes.filter((n) => (sub === 'quotes' ? n.kind === 'quote' : n.kind !== 'quote')).sort((a, b) => b.createdAt - a.createdAt);
  const due = vocab.filter((v) => (v.due || 0) <= Date.now()).length;
  const list = sub === 'vocab'
    ? `<div class="row" style="margin-bottom:12px"><button class="btn primary" id="vAdd">${icon('plus')} أضف كلمة</button><button class="btn" id="vRev">${icon('cards')} راجع (${arNum(due)})</button><button class="btn" id="vAnki">${icon('download')} تصدير لتطبيق Anki</button></div>
       <p class="small muted">عدد الكلمات: ${arNum(vocab.length)}</p>
       <div class="list">${vocab.sort((a, b) => b.createdAt - a.createdAt).map((v) => `<div class="item" data-vgo="${v.id}"><span class="acts"><button class="ib" data-vedit="${v.id}" aria-label="تعديل">${icon('edit')}</button><button class="ib" data-vdel="${v.id}" aria-label="حذف">${icon('trash')}</button></span>
         <h5>${esc(v.word)}</h5><p>${esc(v.meaning)}</p>${v.note ? `<small>${esc(v.note)}</small><br>` : ''}<small>${esc(v.bookTitle || '')}${v.page ? `، ص ${v.page}` : ''}</small></div>`).join('') || '<p class="muted">لم تحفظ كلمات بعد. ظلّل كلمة في أي كتاب واختر «مفردة».</p>'}</div>`
    : `<div class="list">${notes.map((n) => `<div class="item" data-ngo="${n.id}"><span class="acts">${n.kind === 'quote' ? `<button class="ib" data-nquote="${n.id}" aria-label="بطاقة">${icon('quote')}</button>` : ''}<button class="ib" data-ncopy="${n.id}" aria-label="نسخ">${icon('copy')}</button><button class="ib" data-ndel="${n.id}" aria-label="حذف">${icon('trash')}</button></span>
        <small>${esc(byId[n.bookId]?.title || 'كتاب محذوف')} · ص ${n.page} · ${new Date(n.createdAt).toLocaleDateString('ar')}</small>
        ${n.quote ? `<p style="border-inline-start:3px solid ${n.color || 'var(--acc)'};padding-inline-start:10px;margin:6px 0;font-family:Amiri,serif;font-size:17px">${esc(n.quote)}</p>` : ''}
        ${n.text ? `<p>${esc(n.text)}</p>` : ''}</div>`).join('') || `<p class="muted">${sub === 'quotes' ? 'احفظ اقتباسًا من بطاقة الاقتباس بزر «احفظه في دفتري».' : 'ظلّل جملة أو أضف ملاحظة أثناء القراءة لتظهر هنا.'}</p>`}</div>`;
  return `<div class="brand" style="margin-top:16px"><div class="brand-mark">${icon('notebook')}</div><div><h1 style="font-size:28px">الدفتر</h1><p>كل ما كتبته وظلّلته وحفظته</p></div></div>
    <div class="tabs">${[['notes', 'الملاحظات والتظليل'], ['quotes', 'الاقتباسات'], ['vocab', 'مفرداتي']].map(([k, l]) => `<button data-nb="${k}" class="${sub === k ? 'on' : ''}">${l}</button>`).join('')}</div>${list}`;
}

/* ------------ الربط ------------ */
function bind(data) {
  $$('[data-tab]').forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; render(); scrollTo(0, 0); }));
  $$('[data-f]').forEach((b) => (b.onclick = () => { state.filter = b.dataset.f; render(); }));
  $$('[data-nb]').forEach((b) => (b.onclick = () => { state.nb = b.dataset.nb; render(); }));
  const gq = $('#gq');
  gq.oninput = () => { state.q = gq.value; if (state.tab === 'home') { clearTimeout(gq._t); gq._t = setTimeout(() => { render().then(() => { const g = $('#gq'); g.focus(); g.setSelectionRange(g.value.length, g.value.length); }); }, 250); } };
  gq.onkeydown = (e) => { if (e.key === 'Enter') openGlobalSearch(gq.value); };
  $('#addBtn') && ($('#addBtn').onclick = () => pickFiles());
  $('#add2') && ($('#add2').onclick = () => pickFiles());
  $('#scan2') && ($('#scan2').onclick = openScan);
  $('#demo') && ($('#demo').onclick = makeDemo);
  $('#helpBtn').onclick = openHelp;
  $('#menuBtn').onclick = openMenu;
  $('#sortBtn') && ($('#sortBtn').onclick = () => { const o = ['opened', 'added', 'title']; settings.sort = o[(o.indexOf(settings.sort) + 1) % 3]; render(); });
  $$('[data-open]').forEach((el) => {
    el.onclick = (e) => { if (e.target.closest('[data-more]')) return; openBook(el.dataset.open); };
    el.onkeydown = (e) => { if (e.key === 'Enter') openBook(el.dataset.open); };
  });
  $$('[data-more]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); bookMenu(data.books.find((x) => x.id === b.dataset.more), data); }));
  // المكتبة
  $('#scanBtn') && ($('#scanBtn').onclick = openScan);
  $('#parBtn') && ($('#parBtn').onclick = () => import('./parallel.js').then((m) => m.pickParallel()));
  $('#allSearch') && ($('#allSearch').onclick = () => openGlobalSearch(''));
  $('#vocabBtn') && ($('#vocabBtn').onclick = () => import('./vocab.js').then((m) => m.review()));
  $('#goalBtn') && ($('#goalBtn').onclick = async () => { const v = await ask('هدف القراءة اليومي (صفحات)', { value: settings.dailyGoal }); if (v && +v > 0) { settings.dailyGoal = +v; render(); } });
  $('#newShelf') && ($('#newShelf').onclick = async () => { const n = await ask('اسم الرف', { placeholder: 'مثلًا: للدراسة' }); if (n) { await db.put('shelves', { id: uid(), name: n }); render(); } });
  $$('[data-rshelf]').forEach((b) => (b.onclick = async () => { const s = data.shelves.find((x) => x.id === b.dataset.rshelf); const n = await ask('اسم الرف', { value: s.name }); if (n) { s.name = n; await db.put('shelves', s); render(); } }));
  $$('[data-dshelf]').forEach((b) => (b.onclick = async () => { if (await confirmBox('حذف الرف', 'تبقى الكتب في مكتبتك، ويُحذف الرف فقط.', 'احذف')) { await db.del('shelves', b.dataset.dshelf); render(); } }));
  // الدفتر
  const nb = async (sel, fn) => $$(sel).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); fn(b.dataset[Object.keys(b.dataset)[0]]); }));
  nb('[data-ngo]', (id) => { const n = data.notes.find((x) => x.id === id); n && openBook(n.bookId, n.page); });
  nb('[data-ndel]', async (id) => { if (await confirmBox('حذف الملاحظة', 'لا يمكن التراجع.', 'احذف')) { const n = data.notes.find((x) => x.id === id); await db.del('notes', id); if (n?.hlId) await removeHl(n); render(); } });
  nb('[data-ncopy]', (id) => { const n = data.notes.find((x) => x.id === id); const b = data.books.find((x) => x.id === n.bookId); copyText(`${n.quote ? `«${n.quote}»\n` : ''}${n.text || ''}\n— ${b?.title || ''}، ص ${n.page}`.trim()); });
  nb('[data-nquote]', async (id) => { const n = data.notes.find((x) => x.id === id); const b = data.books.find((x) => x.id === n.bookId); (await import('./quote.js')).openQuote({ text: n.quote, book: b, page: n.page }); });
  $('#vAdd') && ($('#vAdd').onclick = () => import('./vocab.js').then((m) => m.addWord({}).then(render)));
  $('#vRev') && ($('#vRev').onclick = () => import('./vocab.js').then((m) => m.review()));
  $('#vAnki') && ($('#vAnki').onclick = () => import('./vocab.js').then((m) => m.exportAnki()));
  nb('[data-vdel]', async (id) => { await db.del('vocab', id); render(); });
  nb('[data-vedit]', (id) => import('./vocab.js').then(async (m) => { const v = await db.get('vocab', id); await m.addWord(v); render(); }));
  nb('[data-vgo]', async (id) => { const v = await db.get('vocab', id); if (v.bookId && data.books.some((b) => b.id === v.bookId)) openBook(v.bookId, v.page); });
}
async function removeHl(n) {
  const a = await db.get('annots', `${n.bookId}|${n.vpage ?? n.page}`);
  if (a) { a.hl = (a.hl || []).filter((h) => h.id !== n.hlId); await db.put('annots', a); }
}

export async function openBook(id, page) {
  const m = await import('./reader.js');
  m.openReader(id, { page });
}
function openScan() { import('./scanner.js').then((m) => m.openScanner([])); }

async function bookMenu(b, data) {
  const s = sheet({
    title: b.title,
    body: `<div class="list">
      <button class="btn" data-a="open">${icon('back')} افتح الكتاب</button>
      <button class="btn" data-a="edit">${icon('edit')} العنوان والمؤلف</button>
      <button class="btn" data-a="shelf">${icon('shelf')} الرفوف</button>
      <button class="btn" data-a="fin">${icon('check')} ${b.finished ? 'لم أنهه بعد' : 'أنهيته'}</button>
      ${b.type === 'pdf' ? `<button class="btn" data-a="ocr">${icon('ocr')} التعرف على نص الكتاب</button>` : ''}
      <button class="btn" data-a="dl">${icon('download')} حفظ الملف الأصلي</button>
      <button class="btn danger" data-a="del">${icon('trash')} حذف من المكتبة</button></div>`,
  });
  s.el.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'open') { s.close(); openBook(b.id); }
    if (a === 'edit') { s.close(); const r = await ask('بيانات الكتاب', { fields: [{ key: 'title', label: 'العنوان', value: b.title }, { key: 'author', label: 'المؤلف', value: b.author }] }); if (r) { b.title = r.title || b.title; b.author = r.author; await db.put('books', b); render(); } }
    if (a === 'shelf') { s.close(); shelfPicker(b, data.shelves); }
    if (a === 'fin') { b.finished = !b.finished; await db.put('books', b); s.close(); render(); }
    if (a === 'ocr') { s.close(); (await import('./ocr.js')).openOcr(b); }
    if (a === 'dl') { const f = await db.get('files', b.id); download(f.blob, `${b.title}.${b.type}`); }
    if (a === 'del') {
      s.close();
      if (await confirmBox('حذف الكتاب', `سيُحذف «${b.title}» وتأشيره وملاحظاته من هذا الجهاز.`, 'احذف')) {
        dropDoc(b.id);
        await Promise.all([db.del('books', b.id), db.del('files', b.id), db.del('texts', b.id)]);
        for (const n of data.notes.filter((n) => n.bookId === b.id)) await db.del('notes', n.id);
        for (const an of data.annots.filter((n) => n.bookId === b.id)) await db.del('annots', an.id);
        render(); toast('حُذف الكتاب');
      }
    }
  };
}
async function shelfPicker(b, shelves) {
  const s = sheet({ title: 'الرفوف', body: `<div class="list" id="shl">${shelves.map((x) => `<label class="set"><span>${esc(x.name)}</span><input type="checkbox" value="${x.id}" ${(b.shelves || []).includes(x.id) ? 'checked' : ''}></label>`).join('') || '<p class="muted">لا رفوف بعد.</p>'}</div>
    <div class="row" style="margin-top:12px"><button class="btn" id="nsh">${icon('plus')} رف جديد</button></div>`, onClose: render });
  s.el.onchange = async (e) => { const v = e.target.value; b.shelves = e.target.checked ? [...new Set([...(b.shelves || []), v])] : (b.shelves || []).filter((x) => x !== v); await db.put('books', b); };
  s.el.querySelector('#nsh').onclick = async () => { s.close(); const n = await ask('اسم الرف'); if (n) { const sh = { id: uid(), name: n }; await db.put('shelves', sh); b.shelves = [...(b.shelves || []), sh.id]; await db.put('books', b); render(); toast(`أُضيف إلى «${n}»`); } };
}

/* ------------ البحث في كل الكتب ------------ */
export async function openGlobalSearch(q0 = '') {
  const s = sheet({ title: 'بحث في كل الكتب', full: true, body: `<form class="row" id="gsf" style="flex-wrap:nowrap"><input id="gsq" type="search" value="${esc(q0)}" placeholder="اكتب كلمة…" style="flex:1"><button class="btn primary">بحث</button></form><div id="gsr" class="res-g"></div>` });
  const run = async () => {
    const q = s.el.querySelector('#gsq').value.trim();
    const out = s.el.querySelector('#gsr');
    if (!q) { out.innerHTML = '<p class="muted small" style="margin-top:12px">يبحث في نصوص كل كتبك وملاحظاتك ومفرداتك دفعة واحدة، ولا يفرّق بين الهمزات والتشكيل.</p>'; return; }
    out.innerHTML = '<p class="muted">يبحث…</p>';
    const [books, texts, notes, vocab] = await Promise.all([db.all('books'), db.all('texts'), db.all('notes'), db.all('vocab')]);
    const byId = Object.fromEntries(books.map((b) => [b.id, b]));
    let html = '', nText = 0, nNotes = 0;
    const nres = [];
    for (const n of notes) { const t = `${n.quote || ''} — ${n.text || ''}`; const m = findAll(t, q)[0]; if (m) nres.push({ kind: 'ملاحظة', t, m, go: [n.bookId, n.page], src: `${byId[n.bookId]?.title || ''}` }); }
    for (const v of vocab) { const t = `${v.word} — ${v.meaning}${v.note ? ' — ' + v.note : ''}`; const m = findAll(t, q)[0]; if (m) nres.push({ kind: 'من مفرداتي', t, m, go: v.bookId ? [v.bookId, v.page] : null, src: v.bookTitle || '' }); }
    nNotes = nres.length;
    if (nres.length) html += `<h4>من ملاحظاتك ومفرداتك</h4>` + nres.map((r) => `<div class="res" ${r.go ? `data-go="${r.go[0]}|${r.go[1]}"` : ''}><small>${r.kind}</small><p>${snippet(r.t, r.m.start, r.m.end, 70)}</p><small>${esc(r.src)}</small></div>`).join('');
    for (const t of texts) {
      const b = byId[t.id]; if (!b) continue;
      const hits = [];
      t.pages.forEach((p, i) => { for (const m of findAll(p, q)) hits.push({ i, m, p }); });
      if (!hits.length) continue;
      nText += hits.length;
      html += `<h4>${esc(b.title)} • ${arNum(hits.length)}</h4>` + hits.slice(0, 40).map((h) => `<div class="res" data-go="${b.id}|${h.i + 1}" data-q="1"><small>${b.type === 'epub' ? 'فصل' : 'صفحة'} ${h.i + 1}</small><p>${snippet(h.p, h.m.start, h.m.end, 60)}</p></div>`).join('') + (hits.length > 40 ? `<p class="small muted">و${arNum(hits.length - 40)} نتيجة أخرى — افتح الكتاب وابحث داخله.</p>` : '');
    }
    out.innerHTML = `<p class="small muted" style="margin:10px 0">النتائج: ${nText} في نصوص الكتب، و${nNotes} في ملاحظاتك</p>` + (html || '<p class="muted">لا نتائج. الكتب الممسوحة تحتاج «التعرف على النص» أولًا.</p>');
    out.querySelectorAll('[data-go]').forEach((el) => (el.onclick = async () => { const [id, p] = el.dataset.go.split('|'); s.close(); const m = await import('./reader.js'); m.openReader(id, { page: +p, search: el.dataset.q ? q : '' }); }));
  };
  s.el.querySelector('#gsf').onsubmit = (e) => { e.preventDefault(); run(); };
  run();
}

/* ------------ القائمة والمساعدة ------------ */
function openHelp() {
  sheet({ title: `${arNum(23)} ميزة في مكتبتك الرقمية`, full: true, body: `<p class="muted">مجاني تمامًا · بلا إعلانات · بلا اشتراكات · بلا علامات مائية</p><div class="feat-list">${FEATURES.map(([t, d], i) => `<div class="feat"><span class="n">${arNum(i + 1)}</span><div><b>${t}</b><small>${d}</small></div></div>`).join('')}</div>
  <div class="card"><b>اختصارات لوحة المفاتيح في القارئ</b><p class="small muted">الأسهم و PageUp/PageDown والمسافة للتقليب · Ctrl+F للبحث · B للعلامة · Esc للخروج · + و − للتكبير</p></div>` });
}
function openMenu() {
  const s = sheet({
    title: 'مكتبتك الرقمية',
    body: `<div class="sec-t">العرض</div>
      <div class="set"><span>ليلي تلقائي من السابعة مساءً</span>${seg('autoNight', [['1', 'نعم'], ['0', 'لا']], settings.autoNight ? '1' : '0')}</div>
      <div class="set"><span>إخفاء الأدوات تلقائيًا</span>${seg('autoHide', [['1', 'نعم'], ['0', 'لا']], settings.autoHide ? '1' : '0')}</div>
      <div class="sec-t">بياناتك</div>
      <div class="list"><button class="btn" id="bk">${icon('download')} نسخة احتياطية (ملاحظات، تأشير، رفوف، مفردات)</button>
      <button class="btn" id="bkf">${icon('download')} نسخة كاملة مع ملفات الكتب</button>
      <button class="btn" id="rs">${icon('upload')} استعادة نسخة</button>
      <button class="btn" id="inst">${icon('wifi')} ثبّت التطبيق ليعمل دون إنترنت</button></div>
      <div class="sec-t">عن مكتبتك الرقمية</div>
      <p class="small muted">مكتبتك الرقمية: قارئ الكتب والـPDF. كل كتبك وملاحظاتك محفوظة على هذا الجهاز وحده، ولا يُرسل شيء إلى أي خادم.</p>`,
  });
  bindSeg(s.el, (k, v) => { settings[k] = v === '1'; });
  s.el.querySelector('#bk').onclick = () => backup(false);
  s.el.querySelector('#bkf').onclick = () => backup(true);
  s.el.querySelector('#rs').onclick = restore;
  s.el.querySelector('#inst').onclick = () => {
    if (window.__installPrompt) { window.__installPrompt.prompt(); window.__installPrompt = null; }
    else toast('من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».', 4500);
  };
}
async function blobToDataURL(b) { return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); }
async function backup(withFiles) {
  toast('يجهّز النسخة…');
  const out = { app: 'qimatr', v: 1, at: Date.now() };
  for (const s of ['books', 'annots', 'notes', 'vocab', 'shelves', 'texts', 'stats']) out[s] = await db.all(s);
  if (withFiles) { out.files = []; for (const f of await db.all('files')) out.files.push({ id: f.id, data: await blobToDataURL(f.blob) }); }
  download(new Blob([JSON.stringify(out)], { type: 'application/json' }), `مكتبتك-الرقمية-نسخة-${today()}.json`);
}
function restore() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = async () => {
    try {
      const d = JSON.parse(await i.files[0].text());
      if (d.app !== 'qimatr') throw new Error('ليس ملف نسخة من مكتبتك الرقمية');
      for (const s of ['books', 'annots', 'notes', 'vocab', 'shelves', 'texts', 'stats']) for (const r of d[s] || []) await db.put(s, r);
      for (const f of d.files || []) await db.put('files', { id: f.id, blob: await (await fetch(f.data)).blob() });
      toast('استُعيدت النسخة'); render();
    } catch (e) { toast('تعذّرت الاستعادة: ' + e.message); }
  };
  i.click();
}

/* ------------ كتاب نموذجي (يُنشأ محليًا) ------------ */
async function makeDemo() {
  const { makeDemoEpub } = await import('./demo.js');
  const blob = await makeDemoEpub();
  const b = await addBook(blob, 'epub', 'دليل مكتبتك الرقمية');
  if (b) openBook(b.id);
}

/* ------------ الإقلاع ------------ */
(async () => {
  window.__u = await import('./util.js');
  bus.addEventListener('library-changed', render);
  // السحب والإفلات
  const dz = document.createElement('div'); dz.className = 'dropzone'; dz.textContent = 'أفلت الكتب هنا'; document.body.appendChild(dz);
  let dc = 0;
  addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { dc++; dz.classList.add('on'); } });
  addEventListener('dragleave', () => { if (--dc <= 0) { dc = 0; dz.classList.remove('on'); } });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); dc = 0; dz.classList.remove('on'); if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e; });
  if (!window.NativeApp && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  // ملفات مفتوحة عبر «فتح باستخدام» (File Handling API)
  if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { const fs = await Promise.all((p.files || []).map((h) => h.getFile())); if (fs.length) importFiles(fs); });
  await render();
  window.__nativeIncoming && window.__nativeIncoming();
})();
