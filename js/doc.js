// طبقة المستندات: PDF عبر pdf.js و EPUB عبر JSZip
import { db, esc } from './util.js';

let pdfjs;
export async function getPdfjs() {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}
let jszipP;
function getJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jszipP) jszipP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/jszip.min.js', import.meta.url).href;
    s.onload = () => res(window.JSZip); s.onerror = rej;
    document.head.appendChild(s);
  });
  return jszipP;
}

const cache = new Map(); // bookId -> doc

export async function openDoc(book) {
  if (cache.has(book.id)) return cache.get(book.id);
  const f = await db.get('files', book.id);
  if (!f) throw new Error('الملف غير موجود');
  const doc = book.type === 'epub' ? await openEpub(f.blob) : await openPdf(f.blob);
  doc.book = book;
  cache.set(book.id, doc);
  return doc;
}
export function dropDoc(id) { const d = cache.get(id); if (d?.pdf) d.pdf.destroy(); cache.delete(id); }

/* ---------------- PDF ---------------- */
export async function openPdf(blob) {
  const lib = await getPdfjs();
  const data = new Uint8Array(await blob.arrayBuffer());
  const pdf = await lib.getDocument({ data, isEvalSupported: false }).promise;
  const doc = { kind: 'pdf', pdf, numPages: pdf.numPages, pages: new Map(), texts: new Map() };
  doc.page = async (n) => {
    if (!doc.pages.has(n)) doc.pages.set(n, pdf.getPage(n));
    return doc.pages.get(n);
  };
  doc.textContent = async (n) => {
    if (!doc.texts.has(n)) doc.texts.set(n, (await doc.page(n)).getTextContent());
    return doc.texts.get(n);
  };
  // نص الصفحة مع مواضع العناصر
  doc.pageText = async (n) => {
    const tc = await doc.textContent(n);
    let s = '', items = [];
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const start = s.length;
      if (it.str && /[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(it.str)) it.str = it.str.normalize('NFKC');
      s += it.str;
      items.push({ it, start, end: s.length });
      if (it.hasEOL) s += '\n'; else if (it.str && !/\s$/.test(it.str)) s += ' ';
    }
    return { text: s, items };
  };
  doc.outline = async () => {
    const out = [];
    try {
      const ol = await pdf.getOutline();
      const walk = async (arr, depth) => {
        for (const o of arr || []) {
          let page = null;
          try {
            let dest = o.dest;
            if (typeof dest === 'string') dest = await pdf.getDestination(dest);
            if (dest) page = (await pdf.getPageIndex(dest[0])) + 1;
          } catch {}
          out.push({ title: o.title, page, depth });
          if (o.items?.length) await walk(o.items, depth + 1);
        }
      };
      await walk(ol, 0);
    } catch {}
    return out;
  };
  return doc;
}

// استخراج نصوص كل الصفحات وحفظها للبحث الشامل
export async function indexPdfText(book, doc, onProgress) {
  const ex = await db.get('texts', book.id);
  if (ex && ex.pages?.length === doc.numPages) return ex;
  const pages = [];
  let chars = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const { text } = await doc.pageText(i);
    pages.push(text); chars += text.trim().length;
    onProgress && onProgress(i / doc.numPages);
  }
  const rec = { id: book.id, pages, source: 'pdf', hasText: chars > doc.numPages * 20 };
  await db.put('texts', rec);
  return rec;
}

export async function thumbFromPdf(doc, w = 300) {
  const page = await doc.page(1);
  const vp0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: w / vp0.width });
  const c = document.createElement('canvas');
  c.width = vp.width; c.height = vp.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c.toDataURL('image/jpeg', 0.75);
}

/* ---------------- EPUB ---------------- */
export async function openEpub(blob) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(blob);
  const read = (p) => zip.file(p)?.async('string');
  const parse = (s, t = 'application/xml') => new DOMParser().parseFromString(s, t);
  const cont = parse(await read('META-INF/container.xml'));
  const opfPath = cont.querySelector('rootfile').getAttribute('full-path');
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const opf = parse(await read(opfPath));
  const meta = (n) => opf.getElementsByTagNameNS('*', n)[0]?.textContent?.trim() || '';
  const manifest = {};
  for (const it of opf.getElementsByTagNameNS('*', 'item')) manifest[it.getAttribute('id')] = { href: it.getAttribute('href'), type: it.getAttribute('media-type'), props: it.getAttribute('properties') || '' };
  const spine = [...opf.getElementsByTagNameNS('*', 'itemref')].map((r) => manifest[r.getAttribute('idref')]).filter((m) => m && /html/.test(m.type)).map((m) => resolve(base, m.href));
  const doc = { kind: 'epub', zip, spine, numPages: spine.length, title: meta('title'), author: meta('creator'), chapters: new Map(), urls: [] };

  // الفهرس: nav.xhtml أو toc.ncx
  doc.outline = async () => {
    const out = [];
    const navItem = Object.values(manifest).find((m) => m.props.includes('nav'));
    const ncxItem = Object.values(manifest).find((m) => m.type === 'application/x-dtbncx+xml');
    const idx = (href, from) => { const p = resolve(from, href.split('#')[0]); const i = spine.indexOf(p); return i >= 0 ? i + 1 : null; };
    if (navItem) {
      const np = resolve(base, navItem.href), nb = np.slice(0, np.lastIndexOf('/') + 1);
      const nd = parse(await read(np), 'application/xhtml+xml');
      const nav = [...nd.getElementsByTagName('nav')].find((n) => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '').includes('toc')) || nd.getElementsByTagName('nav')[0];
      nav && nav.querySelectorAll('a').forEach((a) => {
        let depth = 0, p = a.parentElement; while (p && p !== nav) { if (p.tagName.toLowerCase() === 'ol') depth++; p = p.parentElement; }
        out.push({ title: a.textContent.trim(), page: idx(a.getAttribute('href') || '', nb), depth: Math.max(0, depth - 1) });
      });
    } else if (ncxItem) {
      const np = resolve(base, ncxItem.href), nb = np.slice(0, np.lastIndexOf('/') + 1);
      const nd = parse(await read(np));
      const walk = (el, depth) => { for (const n of el.children) if (n.localName === 'navPoint') { out.push({ title: n.querySelector('text')?.textContent.trim(), page: idx(n.querySelector('content')?.getAttribute('src') || '', nb), depth }); walk(n, depth + 1); } };
      const nm = nd.getElementsByTagNameNS('*', 'navMap')[0]; nm && walk(nm, 0);
    }
    return out;
  };

  doc.chapter = async (n) => {
    if (doc.chapters.has(n)) return doc.chapters.get(n);
    const p = spine[n - 1], cb = p.slice(0, p.lastIndexOf('/') + 1);
    const d = parse(await read(p), 'application/xhtml+xml');
    let bodyEl = d.body || d.getElementsByTagName('body')[0];
    if (!bodyEl) { const d2 = parse(await read(p), 'text/html'); bodyEl = d2.body; }
    bodyEl.querySelectorAll('script,iframe,object,embed,link,style,form').forEach((e) => e.remove());
    for (const el of bodyEl.querySelectorAll('*')) for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
    for (const img of bodyEl.querySelectorAll('img,image')) {
      const attr = img.getAttribute('src') ? 'src' : (img.getAttribute('href') ? 'href' : 'xlink:href');
      const src = img.getAttribute(attr) || img.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (!src) continue;
      const f = zip.file(resolve(cb, src));
      if (f) { const u = URL.createObjectURL(await f.async('blob')); doc.urls.push(u); img.setAttribute(img.tagName.toLowerCase() === 'img' ? 'src' : 'href', u); }
    }
    for (const a of bodyEl.querySelectorAll('a[href]')) {
      const h = a.getAttribute('href');
      if (/^https?:/.test(h)) { a.target = '_blank'; a.rel = 'noopener'; continue; }
      const i = spine.indexOf(resolve(cb, h.split('#')[0]));
      a.removeAttribute('href'); if (i >= 0) a.dataset.ch = i + 1;
    }
    const html = bodyEl.innerHTML;
    const text = bodyEl.textContent.replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
    const ch = { html, text };
    doc.chapters.set(n, ch);
    return ch;
  };
  doc.pageText = async (n) => ({ text: (await doc.chapter(n)).text, items: [] });
  doc.cover = async () => {
    const cid = opf.querySelector('meta[name="cover"]')?.getAttribute('content');
    const ci = (cid && manifest[cid]) || Object.values(manifest).find((m) => m.props.includes('cover-image')) || Object.values(manifest).find((m) => /image/.test(m.type) && /cover/i.test(m.href));
    if (!ci) return null;
    const f = zip.file(resolve(base, ci.href));
    if (!f) return null;
    const b = await f.async('blob');
    return await imgToThumb(URL.createObjectURL(b));
  };
  return doc;
}
function resolve(base, href) {
  const parts = (base + decodeURIComponent(href)).split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
  return out.join('/');
}
export function imgToThumb(url, w = 300) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = w; c.height = Math.round(w * im.height / im.width);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.75));
    };
    im.onerror = () => res(null);
    im.src = url;
  });
}
export async function indexEpubText(book, doc) {
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await doc.chapter(i)).text);
  const rec = { id: book.id, pages, source: 'epub', hasText: true };
  await db.put('texts', rec);
  return rec;
}
export { esc };
