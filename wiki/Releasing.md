# إصدار نسخة جديدة

## 1. الرقم

- **الحاسوب:** `version` في `desktop/package.json`.
- **أندرويد:** `versionCode` (يزيد 1) و`versionName` في `android/app/build.gradle`.
- **التوثيق:**
  - مدخل جديد في `CHANGELOG.md`؛
  - جدول المنصات في `README.md`؛
  - روابط التنزيل في `index.html`.

## 2. الاختبارات

كل اختبارات [الاختبارات](Testing)، واحداً بعد الآخر، ثم التجربة على الأجهزة.

## 3. البناء

```bash
cd desktop
npm run dist            # dist/:         GT-SHARIK-X.AppImage · gt-sharik_X_amd64.deb · gt-sharik-X.x86_64.rpm
npm run dist:global     # dist-global/:  Sharik-Global-X.AppImage · sharik-global_X_amd64.deb · sharik-global-X.x86_64.rpm

cd ../android
./gradlew assembleRelease                    # → GT-SHARIK-X.apk
./gradlew assembleRelease -Pedition=global   # → Sharik-Global-X.apk
```

### تحقق قبل النشر

- **«المحلية» لا تحمل iroh:** لا `@number0` في `app.asar`. و«الشاملة» تحمله، مع `iroh.linux-x64-gnu.node` في `app.asar.unpacked`.
- **حقل النسخة في كل حزمة:**
  - الحاسوب: `sharikEdition: global` في `package.json` داخل حزمة الشاملة، ولا شيء في حزمة المحلية؛
  - أندرويد: `BuildConfig.EDITION`.
- **التوقيع:** ملفا APK موقّعان بشهادة المشروع نفسها.

## 4. أسماء الملفات (مهم)

يختار المحدِّث الملف بنمط اسمه:
- **«المحلية»** والإصدارات السابقة لـ 1.4: `^GT-SHARIK-…` و`^gt-sharik…`.
- **«الشاملة»:** `Sharik-Global-…` و`sharik-global…`.

**لا تسمِّ ملفات «الشاملة» بأي اسم يبدأ بـ `GT-SHARIK-` أو `gt-sharik`**، وإلا انتقل مستخدمو «المحلية» إليها دون أن يختاروا.

## 5. البصمات والنشر

```bash
sha256sum *.AppImage *.deb *.rpm *.apk > SHA256SUMS.txt
# منذ 2.5.1: توقيع البصمات بمفتاح الإصدار (على جهاز صاحب المشروع وحده)
ssh-keygen -Y sign -f ~/.config/sharik-release/release-sign -n file SHA256SUMS.txt
```

1. أنشئ الإصدار على GitHub بالوسم `vX.Y.Z`، وارفع الملفات التسعة: أربعة للمحلية، وأربعة للشاملة، و`SHA256SUMS.txt` وتوقيعه `SHA256SUMS.txt.sig`.
2. يُنسخ الإصدار إلى Codeberg. تأكد أن الملفات هناك كلها وبالأحجام نفسها.
3. تأكد أن الموقعين يعرضان روابط الإصدار الجديد:
   - <https://salehgnutux.github.io/GT-SHARIK/>
   - <https://gnutux.codeberg.page/GT-SHARIK/>

ملاحظات الإصدار نص عادي.

> المحدِّث يرفض أي ملف لا تطابق بصمته `SHA256SUMS.txt`، فلا تنسَ رفع هذا الملف.
