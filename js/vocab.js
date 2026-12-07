// المفردات والبطاقات: حفظ الكلمة، مراجعة متباعدة، تصدير لـ Anki
import { esc, uid, db, icon, toast, sheet, ask, download, copyText, arNum, emit } from './util.js';

export async function addWord(v = {}) {
  const r = await ask(v.id ? 'تعديل الكلمة' : 'أضف كلمة', {
    fields: [
      { key: 'word', label: 'الكلمة', value: v.word || '' },
      { key: 'meaning', label: 'معناها', value: v.meaning || '', multiline: true, placeholder: 'المعنى كما فهمته' },
      { key: 'note', label: 'ملاحظة (اختياري)', value: v.note || '', placeholder: 'مثلًا: تتكرر في الكتابين' },
    ],
  });
  if (!r || !r.word.trim()) return null;
  const rec = { id: v.id || uid(), createdAt: v.createdAt || Date.now(), due: v.due || Date.now(), interval: v.interval || 0, ease: v.ease || 2.5, reps: v.reps || 0, bookId: v.bookId || null, bookTitle: v.bookTitle || '', page: v.page || null, word: r.word.trim(), meaning: r.meaning.trim(), note: r.note.trim() };
  await db.put('vocab', rec);
  toast(v.id ? 'حُفظ التعديل' : `أُضيفت «${rec.word}» إلى مفرداتك`);
  emit('library-changed');
  return rec;
}

// خوارزمية SM-2 مبسطة
function grade(v, q) {
  const day = 86400000;
  if (q < 3) { v.reps = 0; v.interval = 0; v.due = Date.now() + 10 * 60000; }
  else {
    v.reps++;
    v.interval = v.reps === 1 ? 1 : v.reps === 2 ? 3 : Math.round(v.interval * v.ease);
    if (q === 5) v.interval = Math.round(v.interval * 1.3);
    v.due = Date.now() + v.interval * day;
  }
  v.ease = Math.max(1.3, v.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  return v;
}

export async function review() {
  const all = await db.all('vocab');
  const due = all.filter((v) => (v.due || 0) <= Date.now()).sort(() => Math.random() - 0.5);
  const s = sheet({ title: 'مراجعة المفردات', body: '<div id="rv"></div>', onClose: () => emit('library-changed') });
  const box = s.el.querySelector('#rv');
  let i = 0, done = 0;
  const show = () => {
    if (!all.length) { box.innerHTML = '<p class="muted">لا مفردات بعد. ظلّل كلمة في أي كتاب واختر «مفردة».</p>'; return; }
    if (i >= due.length) {
      const next = all.filter((v) => v.due > Date.now()).sort((a, b) => a.due - b.due)[0];
      box.innerHTML = `<div class="flash"><div><h3>أحسنت</h3><p>راجعت ${arNum(done)} ${done === 1 ? 'كلمة' : 'كلمات'} اليوم.</p><p class="muted small">${next ? `المراجعة التالية: ${new Date(next.due).toLocaleString('ar', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}` : ''}</p></div></div>`;
      return;
    }
    const v = due[i];
    box.innerHTML = `<p class="small muted">${arNum(i + 1)} من ${arNum(due.length)}</p><div class="flash" id="fc"><div><h3>${esc(v.word)}</h3><p class="muted small">المس لتظهر المعنى</p></div></div><div id="gr"></div>`;
    box.querySelector('#fc').onclick = () => {
      box.querySelector('#fc').innerHTML = `<div><h3>${esc(v.word)}</h3><p>${esc(v.meaning)}</p>${v.note ? `<p class="small muted">${esc(v.note)}</p>` : ''}<p class="small muted">${esc(v.bookTitle || '')}${v.page ? `، ص ${v.page}` : ''}</p></div>`;
      box.querySelector('#gr').innerHTML = `<div class="grade"><button class="btn danger" data-q="1">نسيت</button><button class="btn" data-q="3">صعب</button><button class="btn primary" data-q="4">جيد</button><button class="btn acc" data-q="5">سهل</button></div>`;
      box.querySelector('.grade').onclick = async (e) => { const q = e.target.closest('[data-q]'); if (!q) return; await db.put('vocab', grade(v, +q.dataset.q)); if (+q.dataset.q < 3) due.push(v); done++; i++; show(); };
    };
  };
  show();
}

export async function exportAnki() {
  const all = await db.all('vocab');
  if (!all.length) return toast('لا مفردات للتصدير');
  const clean = (s) => String(s || '').replace(/[\t\n]/g, ' ');
  const tsv = '#separator:tab\n#html:true\n#columns:الكلمة\tالمعنى\tالمصدر\n' + all.map((v) => `${clean(v.word)}\t${clean(v.meaning)}${v.note ? '<br><small>' + clean(v.note) + '</small>' : ''}\t${clean(v.bookTitle)}${v.page ? ' ص ' + v.page : ''}`).join('\n');
  download(new Blob([tsv], { type: 'text/tab-separated-values' }), 'qimatr-anki.txt');
  const s = sheet({ title: 'تصدير لتطبيق Anki', body: `<p class="small muted">نُزّل ملف نصي مفصول بعلامات الجدولة. في Anki اختر «استيراد ملف» ثم هذا الملف. إن لم يبدأ التنزيل فانسخ النص:</p><textarea rows="8" readonly>${esc(tsv)}</textarea><div class="row end" style="margin-top:10px"><button class="btn primary" id="cp">${icon('copy')} نسخ</button></div>` });
  s.el.querySelector('#cp').onclick = () => copyText(tsv);
}

export async function openVocabSheet() {
  const all = (await db.all('vocab')).sort((a, b) => b.createdAt - a.createdAt);
  const due = all.filter((v) => (v.due || 0) <= Date.now()).length;
  const s = sheet({
    title: 'مفرداتي', full: true,
    body: `<div class="row" style="margin-bottom:10px"><button class="btn primary" id="va">${icon('plus')} أضف كلمة</button><button class="btn" id="vx">${icon('download')} تصدير لتطبيق Anki</button><button class="btn" id="vr">${icon('cards')} راجع (${arNum(due)})</button></div>
      <input type="search" id="vq" placeholder="ابحث في مفرداتك"><p class="small muted">عدد الكلمات: ${all.length}</p><div class="list" id="vl"></div>`,
  });
  const list = (q = '') => {
    const { norm } = window.__u;
    s.el.querySelector('#vl').innerHTML = all.filter((v) => !q || norm(v.word + v.meaning).includes(norm(q))).map((v) => `<div class="item"><h5>${esc(v.word)}</h5><p>${esc(v.meaning)}</p>${v.note ? `<small>${esc(v.note)}</small><br>` : ''}<small>${esc(v.bookTitle || '')}${v.page ? `، ص ${v.page}` : ''}</small></div>`).join('') || '<p class="muted">لا كلمات.</p>';
  };
  list();
  s.el.querySelector('#vq').oninput = (e) => list(e.target.value);
  s.el.querySelector('#va').onclick = async () => { s.close(); await addWord({}); };
  s.el.querySelector('#vx').onclick = exportAnki;
  s.el.querySelector('#vr').onclick = () => { s.close(); review(); };
}
