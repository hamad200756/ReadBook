// جسر تطبيق أندرويد: الحفظ والمشاركة والنطق وزر الرجوع وفتح الملفات من التطبيقات الأخرى
const N = window.NativeApp;
export const isNative = !!N;

const toB64 = (blob) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
export async function nativeSave(blob, name) { N.saveFile(name, blob.type || 'application/octet-stream', await toB64(blob)); }

if (N) {
  document.documentElement.classList.add('native');
  // المشاركة
  navigator.canShare = () => true;
  navigator.share = async ({ files, text, title } = {}) => {
    if (files && files.length) { const f = files[0]; N.shareFile(f.name || 'file', f.type || 'application/octet-stream', await toB64(f), text || ''); }
    else N.shareText(text || title || '');
  };
  // الحافظة
  try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => N.copy(String(t)), readText: async () => '' }, configurable: true }); } catch {}
  // إبقاء الشاشة مضاءة
  try { Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { N.keepAwake(true); return { release: async () => N.keepAwake(false) }; } }, configurable: true }); } catch {}
  // القراءة بصوت عبر محرك النطق في الجهاز
  const utts = {}; let seq = 0;
  class Utt { constructor(t) { this.text = t; this.rate = 1; this.lang = 'ar'; this.voice = null; } }
  const synth = {
    speaking: false,
    speak(u) { const id = 'u' + ++seq; utts[id] = u; N.ttsSpeak(id, String(u.text || ''), +u.rate || 1, u.lang || 'ar'); },
    cancel() { for (const k in utts) delete utts[k]; N.ttsStop(); },
    pause() { this.cancel(); }, resume() {},
    getVoices() { return N.ttsHasArabic() ? [{ name: 'صوت الجهاز (عربي)', lang: 'ar', voiceURI: 'native-ar', default: true }] : [{ name: 'صوت الجهاز', lang: 'und', voiceURI: 'native', default: true }]; },
    addEventListener() {}, removeEventListener() {},
  };
  try { Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true }); } catch { window.speechSynthesis = synth; }
  window.SpeechSynthesisUtterance = Utt;
  window.__nativeTts = (ev, id) => {
    const u = utts[id]; if (!u) return;
    if (ev === 'start') u.onstart && u.onstart({});
    else { delete utts[id]; const f = ev === 'end' ? u.onend : u.onerror; f && f({}); }
  };
  // زر الرجوع في أندرويد
  window.__onBack = () => {
    const sw = [...document.querySelectorAll('.sheet-wrap')].pop();
    if (sw) { sw.querySelector('.close')?.click(); return true; }
    const pop = document.querySelector('.selpop'); if (pop) { pop.remove(); getSelection().removeAllRanges(); return true; }
    const bar = document.querySelector('.abar [data-t=done]'); if (bar) { bar.click(); return true; }
    const par = document.querySelector('.par #px'); if (par) { par.click(); return true; }
    const rd = document.querySelector('.reader [data-a=close]'); if (rd) { rd.click(); return true; }
    return false;
  };
  // ملفات فُتحت من تطبيقات أخرى («فتح باستخدام» أو «مشاركة»)
  window.__nativeIncoming = async () => {
    let list = [];
    try { list = JSON.parse(N.takeIncoming() || '[]'); } catch {}
    if (!list.length) return;
    const files = [];
    for (const it of list) {
      try { const b = await (await fetch(it.url)).blob(); files.push(new File([b], it.name, { type: it.type || b.type })); } catch (e) { console.warn(e); }
    }
    if (files.length) { const m = await import('./app.js'); m.importFiles(files); }
  };
}
