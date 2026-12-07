// الماسح: تصوير الورقة، اكتشاف الحواف، تعديل الزوايا، تصحيح المنظور، وجمع الصفحات في PDF
import { $, $$, icon, toast, sheet, ask, seg, bindSeg, download, clamp } from './util.js';

const pages = []; // {orig: canvas, corners: [[x,y]*4] (0..1), out: canvas, mode}
let S = null;

export function openScanner(files = []) {
  if (S) S.close();
  S = sheet({
    title: 'الماسح', full: true,
    body: `<p class="small muted">صوّر الورقة، فيجد التطبيق حدودها ويقصّها ويعدّل زواياها، ثم يجمع الصفحات في ملف PDF واحد.</p>
      <div class="row"><button class="btn primary" id="cam">${icon('camera')} صوّر ورقة</button><button class="btn" id="pick">${icon('upload')} اختر صورًا</button></div>
      <div class="thumbs" id="th"></div>
      <div class="row sp" id="fin" style="display:none"><span class="small muted" id="cnt"></span><div class="row">${seg('mode', [['color', 'ألوان'], ['gray', 'رمادي'], ['bw', 'أبيض وأسود']], 'gray')}<button class="btn acc" id="mk">${icon('download')} اجمعها في PDF</button></div></div>`,
    onClose: () => { S = null; },
  });
  const inp = (capture) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = !capture; if (capture) i.capture = 'environment'; i.onchange = () => addImages([...i.files]); i.click(); };
  $('#cam', S.el).onclick = () => inp(true);
  $('#pick', S.el).onclick = () => inp(false);
  let outMode = 'gray';
  bindSeg(S.el, (k, v) => { outMode = v; pages.forEach((p) => { p.mode = v; p.out = warp(p); }); renderThumbs(); });
  $('#mk', S.el).onclick = async () => {
    const title = await ask('اسم الملف', { value: `مسح ${new Date().toLocaleDateString('ar')}` });
    if (!title) return;
    toast('يجمع الصفحات…');
    const blob = await buildPdf(pages.map((p) => p.out));
    const { addBook } = await import('./app.js');
    const b = await addBook(blob, 'pdf', title + ' (ممسوح)', { scanned: true });
    download(blob, `${title}.pdf`);
    pages.length = 0;
    S?.close();
    if (b) toast('حُفظ الملف في مكتبتك. شغّل «التعرف على النص» لتبحث فيه.', 4500);
  };
  renderThumbs();
  if (files.length) addImages(files);
}

async function addImages(files) {
  for (const f of files) {
    const c = await fileToCanvas(f);
    const p = { orig: c, corners: detect(c), mode: $('.seg [class=on]', S?.el)?.dataset.v || 'gray' };
    pages.push(p);
    await editCorners(p);
  }
}
function renderThumbs() {
  if (!S) return;
  const th = $('#th', S.el);
  th.innerHTML = pages.map((p, i) => `<div class="th"><img src="${p.out.toDataURL('image/jpeg', 0.5)}" alt="صفحة ${i + 1}" data-e="${i}"><button data-d="${i}" aria-label="حذف">${icon('trash')}</button></div>`).join('');
  $('#fin', S.el).style.display = pages.length ? 'flex' : 'none';
  $('#cnt', S.el).textContent = `${pages.length} صفحة · المس صفحة لتعديل زواياها`;
  th.onclick = (e) => {
    const d = e.target.closest('[data-d]'); if (d) { pages.splice(+d.dataset.d, 1); return renderThumbs(); }
    const ed = e.target.closest('[data-e]'); if (ed) editCorners(pages[+ed.dataset.e]);
  };
}
function fileToCanvas(f) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 2400 / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(im.src); res(c);
    };
    im.onerror = rej;
    im.src = URL.createObjectURL(f);
  });
}

/* ---------- اكتشاف حواف الورقة ---------- */
export function detect(src) {
  const w = 320, h = Math.round(src.height * w / src.width);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h); const hist = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) { const v = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) | 0; g[i] = v; hist[v]++; }
  // عتبة أوتسو
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = w * h - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF; const v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; th = t; } }
  // أكبر منطقة فاتحة متصلة
  const lab = new Int32Array(w * h).fill(-1); let bestN = 0, bestL = -1, L = 0;
  const q = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (g[i] <= th || lab[i] !== -1) continue;
    let qh = 0, qt = 0; q[qt++] = i; lab[i] = L; let n = 0;
    while (qh < qt) { const p = q[qh++]; n++; const px = p % w, py = (p / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = px + dx, ny = py + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const ni = ny * w + nx; if (lab[ni] === -1 && g[ni] > th) { lab[ni] = L; q[qt++] = ni; } } }
    if (n > bestN) { bestN = n; bestL = L; }
    L++;
  }
  if (bestN < w * h * 0.12) return [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]];
  let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], br = [0, 0, -Infinity], bl = [0, 0, Infinity];
  for (let i = 0; i < w * h; i++) {
    if (lab[i] !== bestL) continue;
    const px = i % w, py = (i / w) | 0;
    if (px + py < tl[2]) tl = [px, py, px + py];
    if (px + py > br[2]) br = [px, py, px + py];
    if (px - py > tr[2]) tr = [px, py, px - py];
    if (px - py < bl[2]) bl = [px, py, px - py];
  }
  return [tl, tr, br, bl].map(([px, py]) => [px / w, py / h]);
}

/* ---------- محرر الزوايا ---------- */
function editCorners(p) {
  return new Promise((res) => {
    const s = sheet({
      title: 'تعديل الزوايا', full: true,
      body: `<p class="small muted" style="text-align:center">اسحب الزوايا أو منتصف الأضلاع</p><div class="scan-stage" id="stg"><canvas id="sc"></canvas><svg id="sv"></svg></div>
        <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="auto">${icon('crop')} اكتشاف تلقائي</button><button class="btn" id="full">${icon('expand')} الصورة كاملة</button><button class="btn" id="rot">${icon('rotate')} تدوير</button><button class="btn primary" id="ok">${icon('check')} تم</button></div>`,
      onClose: () => { p.out = p.out || warp(p); renderThumbs(); res(); },
    });
    const c = $('#sc', s.el), svg = $('#sv', s.el);
    const paint = () => { c.width = p.orig.width; c.height = p.orig.height; c.getContext('2d').drawImage(p.orig, 0, 0); requestAnimationFrame(drawSvg); };
    const box = () => { const sr = svg.getBoundingClientRect(), cr = c.getBoundingClientRect(); return { ox: cr.left - sr.left, oy: cr.top - sr.top, w: cr.width, h: cr.height }; };
    const drawSvg = () => {
      const b = box(); const P = p.corners.map(([x, y]) => [b.ox + x * b.w, b.oy + y * b.h]);
      const mids = P.map((a, i) => { const n = P[(i + 1) % 4]; return [(a[0] + n[0]) / 2, (a[1] + n[1]) / 2]; });
      svg.innerHTML = `<polygon points="${P.map((q) => q.join(',')).join(' ')}" fill="rgba(234,162,58,.12)" stroke="#5b55e0" stroke-width="2.5"/>
        ${P.map((q, i) => `<circle data-c="${i}" cx="${q[0]}" cy="${q[1]}" r="16" fill="rgba(255,255,255,.5)" stroke="#5b55e0" stroke-width="3" style="cursor:grab"/>`).join('')}
        ${mids.map((q, i) => `<circle data-m="${i}" cx="${q[0]}" cy="${q[1]}" r="10" fill="#fff" stroke="#5b55e0" stroke-width="3" style="cursor:grab"/>`).join('')}`;
    };
    svg.onpointerdown = (e) => {
      const t = e.target; if (t.dataset.c == null && t.dataset.m == null) return;
      e.preventDefault(); svg.setPointerCapture(e.pointerId);
      const b = box(); const start = [e.clientX, e.clientY]; const orig = p.corners.map((q) => q.slice());
      svg.onpointermove = (ev) => {
        const dx = (ev.clientX - start[0]) / b.w, dy = (ev.clientY - start[1]) / b.h;
        const mv = (i) => { p.corners[i] = [clamp(orig[i][0] + dx, 0, 1), clamp(orig[i][1] + dy, 0, 1)]; };
        if (t.dataset.c != null) mv(+t.dataset.c); else { const i = +t.dataset.m; mv(i); mv((i + 1) % 4); }
        drawSvg();
      };
      svg.onpointerup = () => (svg.onpointermove = null);
    };
    $('#auto', s.el).onclick = () => { p.corners = detect(p.orig); drawSvg(); };
    $('#full', s.el).onclick = () => { p.corners = [[0, 0], [1, 0], [1, 1], [0, 1]]; drawSvg(); };
    $('#rot', s.el).onclick = () => {
      const o = p.orig, r = document.createElement('canvas'); r.width = o.height; r.height = o.width;
      const x = r.getContext('2d'); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(o, 0, 0); p.orig = r;
      p.corners = p.corners.map(([cx, cy]) => [1 - cy, cx]); p.corners.unshift(p.corners.pop()); paint();
    };
    $('#ok', s.el).onclick = () => { p.out = warp(p); s.close(); };
    new ResizeObserver(drawSvg).observe(c);
    paint();
  });
}

/* ---------- تصحيح المنظور ---------- */
function solve(A, b) { // حذف غاوس
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
function homography(src, dst) { // من dst إلى src
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  return [...solve(A, b), 1];
}
export function warp(p) {
  const o = p.orig, W0 = o.width, H0 = o.height;
  const P = p.corners.map(([x, y]) => [x * W0, y * H0]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(dist(P[0], P[1]), dist(P[3], P[2])), H = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const k = Math.min(1, 2000 / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
  const h = homography(P, [[0, 0], [W, 0], [W, H], [0, H]]);
  const sd = o.getContext('2d').getImageData(0, 0, W0, H0).data;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ox = out.getContext('2d'); const id = ox.createImageData(W, H); const dd = id.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = h[6] * x + h[7] * y + 1, u = (h[0] * x + h[1] * y + h[2]) / z, v = (h[3] * x + h[4] * y + h[5]) / z;
    const x0 = Math.floor(u), y0 = Math.floor(v); if (x0 < 0 || y0 < 0 || x0 >= W0 - 1 || y0 >= H0 - 1) continue;
    const fx = u - x0, fy = v - y0, i00 = (y0 * W0 + x0) * 4, i10 = i00 + 4, i01 = i00 + W0 * 4, i11 = i01 + 4, di = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) dd[di + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
    dd[di + 3] = 255;
  }
  enhance(dd, p.mode || 'gray');
  ox.putImageData(id, 0, 0);
  return out;
}
function enhance(d, mode) {
  if (mode === 'color') return;
  // تمديد التباين حسب السطوع
  let lo = 255, hi = 0; const n = d.length / 4; const hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) hist[(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0]++;
  let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.2) { hi = i; break; } }
  const rng = Math.max(20, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    let v = ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) - lo) / rng * 255;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    if (mode === 'bw') v = v > 150 ? 255 : v < 90 ? 0 : (v - 90) * 4.25;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}

/* ---------- كاتب PDF بسيط لصور JPEG ---------- */
export async function buildPdf(canvases) {
  const enc = new TextEncoder();
  const parts = []; const offs = []; let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); if (Array.isArray(body)) body.forEach(push); else push(body); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = canvases.length; const kids = [];
  for (let i = 0; i < n; i++) kids.push(`${3 + i * 3} 0 R`);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`);
  for (let i = 0; i < n; i++) {
    const c = canvases[i];
    const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82))).arrayBuffer());
    const pw = 595, ph = Math.round(595 * c.height / c.width);
    const pn = 3 + i * 3, cn = pn + 1, inn = pn + 2;
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${inn} 0 R >> >> /Contents ${cn} 0 R >>`);
    obj(cn, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    obj(inn, [`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream']);
  }
  const total = 3 + n * 3;
  const xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) push(`${String(offs[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
