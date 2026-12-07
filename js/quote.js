// بطاقة الاقتباس: من الكتاب إلى صورة جاهزة للنشر
import { $, esc, uid, db, icon, toast, sheet, seg, bindSeg, download, copyText, arNum } from './util.js';

const COLORS = ['#2e2a85', '#f6efdc', '#15142a', '#2f5d3a', '#6b1f2e', '#1f5b63', '#f6dde3', '#ffffff'];
const FONTS = { naskh: ['Amiri', 'نسخي'], modern: ['Readex Pro', 'عصري'], kufi: ['Reem Kufi', 'كوفي'] };
const MARKS = { guil: ['»', '«'], dq: ['”', '“'], par: ['(', ')'], br: ['[', ']'], dash: ['—', '—'], none: ['', ''] };
const SIZES = { post: [1080, 1350], square: [1080, 1080], story: [1080, 1920] };
let Q = JSON.parse(localStorage.getItem('qimatr-quote') || 'null') || { color: '#2e2a85', style: 'classic', size: 'post', marks: 'guil', font: 'naskh', showTitle: true, showAuthor: true, showPage: true, showCover: false, showBrand: false };
const save = () => { try { localStorage.setItem('qimatr-quote', JSON.stringify(Q)); } catch {} };

function lum(hex) { const n = parseInt(hex.slice(1), 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }

export async function openQuote({ text, book, page }) {
  text = String(text || '').replace(/\s+/g, ' ').trim();
  const s = sheet({
    title: 'بطاقة اقتباس', full: true,
    body: `<div class="qprev"><canvas id="qc"></canvas></div>
    <div class="qgrid">
      <div class="swatches" id="qcol">${COLORS.map((c) => `<button class="sw ${Q.color === c ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="لون"></button>`).join('')}<label class="sw" style="background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red);position:relative;overflow:hidden" aria-label="لون مخصص"><input type="color" id="qcustom" value="${Q.color}" style="opacity:0;position:absolute;inset:0"></label></div>
      <div class="row">${seg('style', [['classic', 'كلاسيكي'], ['card', 'بطاقة'], ['side', 'جانبي']], Q.style)}${seg('size', [['square', 'مربع'], ['post', 'منشور'], ['story', 'قصة']], Q.size)}</div>
      <div class="row">${seg('marks', [['guil', '« »'], ['dq', '“ ”'], ['par', '( )'], ['br', '[ ]'], ['dash', '— —'], ['none', 'بلا']], Q.marks)}</div>
      <div class="row">${seg('font', Object.entries(FONTS).map(([k, v]) => [k, v[1]]), Q.font)}</div>
      <div class="row" id="qtog">${[['showTitle', 'اسم الكتاب'], ['showAuthor', 'المؤلف'], ['showPage', 'رقم الصفحة'], ['showCover', 'الغلاف'], ['showBrand', 'اسم التطبيق']].map(([k, l]) => `<button class="tog ${Q[k] ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
      <label class="form"><span class="small muted">نص الاقتباس</span><textarea id="qt" rows="3">${esc(text)}</textarea></label>
    </div>
    <div class="qacts">
      <button class="btn primary wide" data-q="share">${icon('share')} مشاركة الصورة</button>
      <button class="btn" data-q="text">${icon('text')} مشاركة نصًا</button>
      <button class="btn" data-q="save">${icon('download')} حفظ الصورة</button>
      <button class="btn" data-q="copy">${icon('copy')} نسخ</button>
      <button class="btn" data-q="nb">${icon('bookmark')} احفظه في دفتري</button>
      <button class="btn" data-q="word">${icon('word')} أضف للمفردات</button></div>`,
  });
  const c = s.el.querySelector('#qc');
  let coverImg = null;
  if (book?.cover) { coverImg = new Image(); coverImg.src = book.cover; await coverImg.decode().catch(() => {}); }
  const draw = async () => {
    const [f] = FONTS[Q.font];
    try { await Promise.all([document.fonts.load(`60px "${f}"`), document.fonts.load('30px "Readex Pro"')]); } catch {}
    drawCard(c, { text: s.el.querySelector('#qt').value.trim(), book, page, coverImg });
  };
  bindSeg(s.el, (k, v) => { Q[k] = v; save(); draw(); });
  s.el.querySelector('#qcol').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; Q.color = b.dataset.c; save(); s.el.querySelectorAll('#qcol .sw').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
  s.el.querySelector('#qcustom').oninput = (e) => { Q.color = e.target.value; save(); draw(); };
  s.el.querySelector('#qtog').onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; Q[b.dataset.k] = !Q[b.dataset.k]; b.classList.toggle('on'); save(); draw(); };
  s.el.querySelector('#qt').oninput = draw;
  const fname = () => `اقتباس-${(book?.title || 'مكتبتك الرقمية').slice(0, 30)}.png`;
  const blob = () => new Promise((r) => c.toBlob(r, 'image/png'));
  const plain = () => { const t = s.el.querySelector('#qt').value.trim(); return `«${t}»\n— ${book?.title || ''}${book?.author ? '، ' + book.author : ''}${page ? `، ص ${page}` : ''}`; };
  s.el.querySelector('.qacts').onclick = async (e) => {
    const a = e.target.closest('[data-q]')?.dataset.q; if (!a) return;
    if (a === 'share') {
      const b = await blob(); const file = new File([b], fname(), { type: 'image/png' });
      try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: plain() }); else download(b, fname()); }
      catch (err) { if (err?.name !== 'AbortError') download(b, fname()); }
    }
    if (a === 'save') download(await blob(), fname());
    if (a === 'text') { try { if (navigator.share) await navigator.share({ text: plain() }); else copyText(plain()); } catch (err) { if (err?.name !== 'AbortError') copyText(plain()); } }
    if (a === 'copy') copyText(plain());
    if (a === 'nb') { await db.put('notes', { id: uid(), bookId: book?.id, page: page || 1, quote: s.el.querySelector('#qt').value.trim(), text: '', kind: 'quote', createdAt: Date.now() }); toast('حُفظ في دفترك'); }
    if (a === 'word') (await import('./vocab.js')).addWord({ word: s.el.querySelector('#qt').value.trim().split(/\s+/).slice(0, 3).join(' '), bookId: book?.id, bookTitle: book?.title, page });
  };
  draw();
}

function wrap(x, text, maxW) {
  const words = text.split(/\s+/); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}
export function drawCard(c, { text, book, page, coverImg }) {
  const [W, H] = SIZES[Q.size];
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.direction = 'rtl';
  const bg = Q.color, dark = lum(bg) < 0.55;
  let ink = dark ? '#ffffff' : '#1f1b4d', sub = dark ? 'rgba(255,255,255,.75)' : 'rgba(31,27,77,.7)';
  const acc = '#eaa23a';
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  let area = { x: 120, y: 200, w: W - 240, h: H - 520 };
  if (Q.style === 'classic') {
    x.fillStyle = dark ? 'rgba(255,255,255,.06)' : 'rgba(31,27,77,.05)';
    x.beginPath(); x.arc(150, 150, 260, 0, 7); x.fill();
    x.beginPath(); x.arc(W - 60, H - 80, 220, 0, 7); x.fill();
  } else if (Q.style === 'card') {
    const m = 70;
    x.fillStyle = dark ? '#fffdf8' : '#ffffff';
    x.shadowColor = 'rgba(0,0,0,.25)'; x.shadowBlur = 40; x.shadowOffsetY = 16;
    x.beginPath(); x.roundRect(m, m, W - m * 2, H - m * 2, 40); x.fill();
    x.shadowColor = 'transparent';
    ink = '#1f1b4d'; sub = 'rgba(31,27,77,.65)';
    area = { x: 160, y: 220, w: W - 320, h: H - 560 };
  } else {
    x.fillStyle = acc; x.fillRect(W - 90, 160, 14, H - 420);
    area = { x: 110, y: 180, w: W - 260, h: H - 500 };
  }
  // النص بحجم يملأ المساحة
  const fam = FONTS[Q.font][0];
  let fs = 86, lines;
  const lh = Q.font === 'naskh' ? 1.75 : 1.6;
  for (; fs > 30; fs -= 3) { x.font = `${Q.font === 'modern' ? 500 : 700} ${fs}px "${fam}"`; lines = wrap(x, text, area.w); if (lines.length * fs * lh <= area.h) break; }
  const totalH = lines.length * fs * lh;
  let y = area.y + (area.h - totalH) / 2 + fs * lh * 0.62;
  const align = Q.style === 'side' ? 'right' : 'center';
  const tx = align === 'center' ? area.x + area.w / 2 : area.x + area.w;
  x.textAlign = align; x.fillStyle = ink; x.textBaseline = 'alphabetic';
  // علامات التنصيص
  const [mo, mc] = MARKS[Q.marks];
  if (mo) {
    x.save(); x.direction = 'ltr'; x.font = `700 ${Math.round(fs * 1.4)}px "Readex Pro"`; x.fillStyle = acc;
    if (Q.marks === 'guil' || Q.marks === 'dq') {
      x.textAlign = 'right'; x.fillText(mo, area.x + area.w, area.y + (area.h - totalH) / 2 - fs * 0.3);
      x.textAlign = 'left'; x.fillText(mc, area.x, area.y + (area.h + totalH) / 2 + fs * 1.2);
    }
    x.restore();
  }
  lines.forEach((l, i) => {
    let t = l;
    if (mo && !['guil', 'dq'].includes(Q.marks)) { if (i === 0) t = mo + t; if (i === lines.length - 1) t = t + mc; }
    x.fillText(t, tx, y); y += fs * lh;
  });
  // التذييل
  let fy = H - (Q.style === 'card' ? 230 : 210);
  const cx = align === 'center' ? W / 2 : area.x + area.w;
  if (Q.showCover && coverImg?.naturalWidth) {
    const ch = 150, cw = ch * coverImg.naturalWidth / coverImg.naturalHeight;
    const cxx = align === 'center' ? W / 2 - cw / 2 : cx - cw;
    x.save(); x.shadowColor = 'rgba(0,0,0,.3)'; x.shadowBlur = 18; x.drawImage(coverImg, cxx, fy - ch - 40, cw, ch); x.restore();
    fy += 10;
  } else {
    x.fillStyle = acc; x.fillRect(align === 'center' ? W / 2 - 40 : cx - 80, fy - 46, 80, 5);
  }
  x.textAlign = align;
  if (Q.showTitle && book?.title) { x.fillStyle = ink; x.font = `600 38px "Readex Pro"`; x.fillText(book.title, cx, fy); fy += 50; }
  const meta = [Q.showAuthor && book?.author ? book.author : '', Q.showPage && page ? `صفحة ${arNum(page)}` : ''].filter(Boolean).join(' · ');
  if (meta) { x.fillStyle = sub; x.font = `400 30px "Readex Pro"`; x.fillText(meta, cx, fy); fy += 46; }
  if (Q.showBrand) { x.fillStyle = sub; x.font = `500 30px "Readex Pro"`; x.fillText('مكتبتك الرقمية', cx, Math.min(H - 60, fy + 10)); }
}
