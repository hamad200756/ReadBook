// كتاب نموذجي بصيغة EPUB يُنشأ على الجهاز: دليل مكتبتك الرقمية
const CH = [
  ['مقدمة: ما مكتبتك الرقمية؟', `<p><bdi>مكتبتك الرقمية</bdi> مكتبة صغيرة تحملها في جيبك، تقرأ فيها كتب PDF وEPUB، وتحفظ كتبك كما هي، ولا تزاحمك فيها الإعلانات ولا تطلب منك اشتراكًا.</p>
<p>هذا الكتاب نموذج صغير صُنع داخل التطبيق لتجرّب عليه. اقلب صفحاته، وابحث فيه، وظلّل جملة تعجبك، واسمعه بصوت جهازك.</p>
<blockquote><p>الكتاب الجيد صديق لا يخون، وجليس لا يملّ، ومعلّم يعطيك ولا يأخذ منك.</p></blockquote>
<p>جرّب الآن: المس وسط الشاشة لتظهر الأدوات، ثم المس زر البحث واكتب كلمة «الكتاب» لترى كيف تُلوَّن النتائج.</p>`],
  ['القراءة كما تحب', `<p>تفتح الكتاب فتختفي الأزرار بعد لحظات وتبقى الصفحة وحدها. المس وسط الشاشة لتظهر القائمة، والمس جانبيها لتقلّب. وفي ملفات PDF قرّب إصبعين أو المس مرتين لتكبّر.</p>
<p>من زر الألوان أعلى الشاشة تختار طريقة العرض: تمرير طويل، أو صفحة، أو صفحتان متجاورتان كالكتاب المفتوح. وتختار اللون: فاتح أو ورق أو ليلي، وتخفّف الضوء الأزرق بشريط «إراحة العين».</p>
<p>وإن كانت عينك تتعب من الحروف الصغيرة في كتاب ممسوح، فجرّب «القراءة المكبّرة»: يعيد التطبيق ترتيب نص الصفحة بخط كبير يملأ الشاشة، فلا تضطر لتكبير الصفحة وتحريكها يمينًا ويسارًا.</p>
<p>ولمن يقرأ على أجهزة الحبر الإلكتروني وضع خاص: أبيض وأسود بلا حركة ولا ظلال، صفحة صفحة.</p>`],
  ['التأشير والدراسة', `<p>حدّد جملة بإصبعك فتظهر لك أدوات: ظلّل، أو اكتب ملاحظة، أو اصنع منها بطاقة اقتباس جميلة تنشرها، أو احفظ كلمة جديدة في مفرداتك لتراجعها لاحقًا.</p>
<p>المفردات تتحول إلى بطاقات مراجعة: ما تتذكره يبتعد، وما تنساه يعود قريبًا. خمس دقائق من المراجعة يوميًا تثبّت مفرداتك. ويمكنك تصديرها لتطبيق Anki.</p>
<p>وفي ملفات PDF تكتب وترسم وتضع ملصقاتك وتوقيعك في طبقة خاصة فوق الملف، فيبقى الأصل كما هو.</p>
<p>وكل ما تكتبه يجتمع في «الدفتر»: تظليلك وملاحظاتك واقتباساتك ومفرداتك، مرتبة باسم الكتاب ورقم الصفحة.</p>`],
  ['الماسح والكتب المصوّرة', `<p>صوّر ورقة بالكاميرا، فيجد التطبيق حدودها ويقصّها ويعدّل زواياها، ثم يجمع الصفحات في ملف PDF واحد. صوّر أوراق الجامعة وأرسلها ملفًا واحدًا.</p>
<p>الكتاب الممسوح صور لا يُنسخ منها شيء. لكن مكتبتك الرقمية يقرأ الصور ويحوّلها إلى نص تبحث فيه وتسمعه. والتعرف على العربية ما زال تجريبيًا، فراجع النص قبل أن تعتمد عليه.</p>`],
  ['خصوصيتك', `<p>كتبك تبقى على جهازك. لا حساب، ولا خادم، ولا تتبّع. وتصدّر نسخة احتياطية من ملاحظاتك وتأشيرك ورفوفك في ملف واحد متى شئت.</p>
<p>ويُثبَّت مكتبتك الرقمية على الشاشة الرئيسية كأي تطبيق، ويعمل دون اتصال بالإنترنت.</p>
<p>مجاني تمامًا. بلا إعلانات، بلا اشتراكات، بلا علامات مائية. قراءة ممتعة.</p>`],
];
export async function makeDemoEpub() {
  if (!window.JSZip) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = new URL('../vendor/jszip.min.js', import.meta.url).href; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  const z = new window.JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const x = (t, b) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ar" dir="rtl"><head><title>${t}</title></head><body>${b}</body></html>`;
  CH.forEach(([t, b], i) => z.file(`OEBPS/ch${i + 1}.xhtml`, x(t, `<h1>${t}</h1>${b}`)));
  z.file('OEBPS/nav.xhtml', x('الفهرس', `<nav epub:type="toc"><h1>الفهرس</h1><ol>${CH.map(([t], i) => `<li><a href="ch${i + 1}.xhtml">${t}</a></li>`).join('')}</ol></nav>`));
  z.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">qimatr-guide</dc:identifier><dc:title>دليل مكتبتك الرقمية</dc:title><dc:creator>مكتبتك الرقمية</dc:creator><dc:language>ar</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${CH.map((_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine page-progression-direction="rtl">${CH.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
  return z.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
}
