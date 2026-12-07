# مكتبتك الرقمية

**تحميل التطبيق:** من صفحة [Releases](../../releases/latest) حمّل ملف `s.read_pdf.apk` وافتحه على جوالك.

قارئ كتب PDF وEPUB بالعربية: بلا إعلانات، بلا اشتراكات، ويعمل بلا إنترنت. كل الكتب والملاحظات تبقى على الجهاز.

## المزايا
- قراءة بالتمرير أو صفحة أو صفحتين، ألوان فاتح/ورق/ليلي، راحة العين، وضع الحبر الإلكتروني
- لمس للتقليب وتكبير بإصبعين، تدوير ووضوح وقص الهوامش وقسمة صفحتي المسح
- القراءة المكبّرة، البحث بلا تفريق بين الهمزات والتشكيل، الفهرس والعلامات وخريطة الكتاب
- مسطرة القراءة والتمرير التلقائي، القراءة بصوت مع مؤقت نوم وقواعد نطق
- التأشير (قلم، تظليل، ملصقات، توقيع)، بطاقات الاقتباس، المفردات مع المراجعة والتصدير لـ Anki
- البحث في كل المكتبة، الرفوف، الدفتر، الإحصاءات والهدف اليومي، النسخ الاحتياطي
- الماسح (اكتشاف الحواف وتصحيح المنظور وجمع الصفحات في PDF)، والتعرف على النص (OCR) بلا إنترنت
- قراءة ملفين متوازيين مع التقليب المرتبط

## التشغيل على الويب
```
python3 -m http.server
```
ثم افتح http://localhost:8000

## بناء تطبيق أندرويد (APK)
```
sudo apt install android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange
android/build.sh
```
ينتج `s.read_pdf.apk`. عند أول بناء يُنشأ مفتاح توقيع `android/sread.keystore`؛ احتفظ به خارج المستودع، فكل تحديث يجب أن يوقَّع به.

## المكتبات
- [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0)
- [JSZip](https://github.com/Stuk/jszip) (MIT)
- [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0)
- خطوط Readex Pro وAmiri وReem Kufi وLalezar (SIL OFL)

## البناء التلقائي على GitHub
عند كل رفع إلى `main` يبني GitHub Actions ملف APK وينشره في Releases.
ليكون التوقيع ثابتًا بين التحديثات، أضف مفتاحك سرًّا باسم `KEYSTORE_B64` (Settings → Secrets and variables → Actions):
```
base64 -w0 android/sread.keystore
```
