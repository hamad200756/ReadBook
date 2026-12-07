#!/usr/bin/env bash
# يبني ملف APK لتطبيق مكتبتك الرقمية باستخدام أدوات أندرويد من حزم أوبونتو
# المتطلبات: apt install android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange
set -euo pipefail
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
cd "$(dirname "$0")"
SDK_JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
OUT=build
rm -rf $OUT && mkdir -p $OUT/classes $OUT/assets/www $OUT/gen
# 1) ملفات الواجهة
W=..
cp -r $W/index.html $W/css $W/js $W/fonts $W/icon.svg $W/manifest.webmanifest $OUT/assets/www/
mkdir -p $OUT/assets/www/vendor && cp -r $W/vendor/* $OUT/assets/www/vendor/
# 2) الأيقونات (تُولَّد مرة واحدة بـ make-icons.js)
[ -f res/mipmap-xxxhdpi/ic_launcher.png ] || node make-icons.js
# 3) R.java والتغليف
aapt package -f -m -J $OUT/gen -M AndroidManifest.xml -S res -I $SDK_JAR
javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath $SDK_JAR -d $OUT/classes \
  $OUT/gen/com/sread/pdf/R.java src/com/sread/pdf/*.java
dalvik-exchange --dex --min-sdk-version=23 --output=$OUT/classes.dex $OUT/classes
aapt package -f -M AndroidManifest.xml -S res -A $OUT/assets -I $SDK_JAR -0 gz -0 wasm -0 woff2 -F $OUT/app.unsigned.apk
(cd $OUT && aapt add -f app.unsigned.apk classes.dex >/dev/null)
zipalign -f -p 4 $OUT/app.unsigned.apk $OUT/app.aligned.apk
# 4) التوقيع
[ -f sread.keystore ] || keytool -genkeypair -keystore sread.keystore -storepass sreadpdf -keypass sreadpdf \
  -alias sread -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=s.read_pdf" >/dev/null 2>&1
apksigner sign --ks sread.keystore --ks-pass pass:sreadpdf --key-pass pass:sreadpdf --ks-key-alias sread \
  --min-sdk-version 23 --out $OUT/app.signed.apk $OUT/app.aligned.apk
apksigner verify $OUT/app.signed.apk
mv $OUT/app.signed.apk "../مكتبتك-الرقمية.apk" && ls -la "../مكتبتك-الرقمية.apk"
